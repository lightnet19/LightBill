'use client';
import { useEffect, useState, useCallback, useEffectEvent, useRef } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, dateInputValue, formatDate, formatDateTime, getUser, timeAgo } from '@/lib/api';
import { Action, can } from '@/lib/permissions';

interface Device {
  id: string;
  category: string;
  brand: string;
  model: string;
  sn: string;
  macAddress: string | null;
  status: string;
  supplier: string | null;
  purchaseDate: string | null;
  warrantyExpiry: string | null;
  notes: string | null;
  staffId: string | null;
  customerId: string | null;
  staff?: { id: string; name: string } | null;
  customer?: { id: string; name: string } | null;
  createdAt: string;
}

interface Consumable {
  id: string;
  category: string;
  name: string;
  quantity: number;
  unit: string;
  minStockLevel: number;
}

interface InventoryLog {
  id: string;
  assetType: string;
  action: string;
  quantityChange: number | null;
  actorId: string;
  actor: { id: string; name: string; role: string };
  deviceAsset?: { id: string; brand: string; model: string; sn: string } | null;
  consumable?: { id: string; name: string; unit: string } | null;
  description: string;
  createdAt: string;
}

interface Staff {
  id: string;
  name: string;
  role: string;
}

interface Customer {
  id: string;
  name: string;
}

export default function InventoryPage() {
  // Tabs: 'devices' | 'consumables' | 'logs'
  const [activeTab, setActiveTab] = useState<'devices' | 'consumables' | 'logs'>('devices');
  
  // Data States
  const [devices, setDevices] = useState<Device[]>([]);
  const [consumables, setConsumables] = useState<Consumable[]>([]);
  const [logs, setLogs] = useState<InventoryLog[]>([]);
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [tenantSettings, setTenantSettings] = useState<{ requireAssetHandover: boolean } | null>(null);

  // UI / Filters States
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // Modals States
  const [showAddDeviceModal, setShowAddDeviceModal] = useState(false);
  const [showAddConsumableModal, setShowAddConsumableModal] = useState(false);
  const [showAdjustConsumableModal, setShowAdjustConsumableModal] = useState(false);
  const [showBorrowModal, setShowBorrowModal] = useState(false);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [showEditDeviceModal, setShowEditDeviceModal] = useState(false);

  // Selected Items for Actions
  const [selectedDevice, setSelectedDevice] = useState<Device | null>(null);
  const [selectedConsumable, setSelectedConsumable] = useState<Consumable | null>(null);

  // Forms States
  const [deviceForm, setDeviceForm] = useState({
    category: 'ONT',
    brand: '',
    model: '',
    sns: '', // Textarea for bulk Serial Numbers
    macAddress: '',
    supplier: '',
    purchaseDate: '',
    warrantyExpiry: '',
    notes: '',
  });

  const [editDeviceForm, setEditDeviceForm] = useState({
    id: '',
    category: 'ONT',
    brand: '',
    model: '',
    sn: '',
    macAddress: '',
    status: '',
    supplier: '',
    purchaseDate: '',
    warrantyExpiry: '',
    notes: '',
  });

  const [consumableForm, setConsumableForm] = useState({
    category: 'Kabel FO',
    name: '',
    quantity: 0,
    unit: 'pcs',
    minStockLevel: 5,
  });

  const [adjustForm, setAdjustForm] = useState({
    quantityChange: '',
    action: 'CONSUMED',
    reason: '',
  });

  const [borrowForm, setBorrowForm] = useState({
    staffId: '',
    description: '',
  });

  const [installForm, setInstallForm] = useState({
    customerId: '',
    useConsumables: [] as { consumableId: string; quantity: number; name: string; unit: string }[],
    description: '',
  });

  const [returnForm, setReturnForm] = useState({
    targetStatus: 'AVAILABLE',
    description: '',
  });

  // Loaders
  const loadTenantSettings = useCallback(async () => {
    if (!can(getUser(), Action.MANAGE_SETTINGS)) return;
    try {
      const res = await apiFetch('/api/tenant');
      if (res.ok) {
        setTenantSettings(await res.json());
      }
    } catch (err) {
      console.error('Gagal memuat pengaturan tenant:', err);
    }
  }, []);

  const loadDevices = useCallback(async () => {
    try {
      const res = await apiFetch('/api/inventory/devices');
      if (res.ok) {
        setDevices(await res.json());
      }
    } catch (err) {
      console.error('Gagal memuat perangkat:', err);
    }
  }, []);

  const loadConsumables = useCallback(async () => {
    try {
      const res = await apiFetch('/api/inventory/consumables');
      if (res.ok) {
        setConsumables(await res.json());
      }
    } catch (err) {
      console.error('Gagal memuat consumable:', err);
    }
  }, []);

  const loadLogs = useCallback(async () => {
    try {
      const res = await apiFetch('/api/inventory/logs');
      if (res.ok) {
        setLogs(await res.json());
      }
    } catch (err) {
      console.error('Gagal memuat log:', err);
    }
  }, []);

  const loadStaff = useCallback(async () => {
    if (!can(getUser(), Action.VIEW_STAFF)) return;
    try {
      const res = await apiFetch('/api/staff');
      if (res.ok) {
        setStaffList((await res.json()).staff || []);
      }
    } catch (err) {
      console.error('Gagal memuat staf:', err);
    }
  }, []);

  const loadCustomers = useCallback(async () => {
    try {
      const res = await apiFetch('/api/customers');
      if (res.ok) {
        setCustomers(await res.json());
      }
    } catch (err) {
      console.error('Gagal memuat pelanggan:', err);
    }
  }, []);

  const initData = useCallback(async () => {
    setLoading(true);
    await Promise.all([
      loadTenantSettings(),
      loadDevices(),
      loadConsumables(),
      loadLogs(),
      loadStaff(),
      loadCustomers(),
    ]);
    setLoading(false);
  }, [loadTenantSettings, loadDevices, loadConsumables, loadLogs, loadStaff, loadCustomers]);

  // Actions
  const handleToggleHandover = async () => {
    if (!tenantSettings) return;
    const nextVal = !tenantSettings.requireAssetHandover;
    try {
      const res = await apiFetch('/api/tenant', {
        method: 'PUT',
        body: JSON.stringify({ requireAssetHandover: nextVal }),
      });
      if (res.ok) {
        setTenantSettings({ ...tenantSettings, requireAssetHandover: nextVal });
      } else {
        alert('Gagal memperbarui pengaturan serah terima');
      }
    } catch {
      alert('Terjadi kesalahan saat menyimpan pengaturan');
    }
  };

  const handleAddDevice = async () => {
    const snsArray = deviceForm.sns
      .split(/[\n,]+/)
      .map(s => s.trim())
      .filter(Boolean);

    if (snsArray.length === 0) {
      alert('Tulis setidaknya satu Serial Number.');
      return;
    }

    const items = snsArray.map(sn => ({
      sn,
      macAddress: deviceForm.macAddress || null,
    }));

    try {
      const res = await apiFetch('/api/inventory/devices', {
        method: 'POST',
        body: JSON.stringify({
          category: deviceForm.category,
          brand: deviceForm.brand,
          model: deviceForm.model,
          items,
          supplier: deviceForm.supplier || null,
          purchaseDate: deviceForm.purchaseDate || null,
          warrantyExpiry: deviceForm.warrantyExpiry || null,
          notes: deviceForm.notes || null,
        }),
      });

      const data = await res.json();
      if (res.ok) {
        if (data.errors && data.errors.length > 0) {
          alert(`Berhasil menambahkan ${data.count} perangkat. Beberapa item gagal:\n${data.errors.join('\n')}`);
        } else {
          alert(`Berhasil mendaftarkan ${data.count} perangkat.`);
        }
        setShowAddDeviceModal(false);
        // Reset Form
        setDeviceForm({
          category: 'ONT',
          brand: '',
          model: '',
          sns: '',
          macAddress: '',
          supplier: '',
          purchaseDate: '',
          warrantyExpiry: '',
          notes: '',
        });
        loadDevices();
        loadLogs();
      } else {
        alert(`Gagal: ${data.error || 'Terjadi kesalahan'}`);
      }
    } catch {
      alert('Terjadi kesalahan koneksi.');
    }
  };

  const handleEditDevice = async () => {
    try {
      const res = await apiFetch(`/api/inventory/devices/${editDeviceForm.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          category: editDeviceForm.category,
          brand: editDeviceForm.brand,
          model: editDeviceForm.model,
          sn: editDeviceForm.sn,
          macAddress: editDeviceForm.macAddress || null,
          // Only when changed here: the device may have been lent out since the form opened.
          ...(editDeviceForm.status !== selectedDevice?.status ? { status: editDeviceForm.status } : {}),
          supplier: editDeviceForm.supplier || null,
          purchaseDate: editDeviceForm.purchaseDate || null,
          warrantyExpiry: editDeviceForm.warrantyExpiry || null,
          notes: editDeviceForm.notes || null,
        }),
      });

      if (res.ok) {
        setShowEditDeviceModal(false);
        loadDevices();
        loadLogs();
      } else {
        const data = await res.json();
        alert(`Gagal menyimpan: ${data.error || 'Terjadi kesalahan'}`);
      }
    } catch {
      alert('Gagal menyimpan perangkat');
    }
  };

  const handleDeleteDevice = async (id: string, label: string) => {
    if (!confirm(`Hapus perangkat "${label}" dari sistem?`)) return;
    try {
      const res = await apiFetch(`/api/inventory/devices/${id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        loadDevices();
        loadLogs();
      } else {
        const data = await res.json();
        alert(`Gagal menghapus: ${data.error || 'Terjadi kesalahan'}`);
      }
    } catch {
      alert('Terjadi kesalahan koneksi.');
    }
  };

  const handleAddConsumable = async () => {
    try {
      const res = await apiFetch('/api/inventory/consumables', {
        method: 'POST',
        body: JSON.stringify(consumableForm),
      });

      if (res.ok) {
        setShowAddConsumableModal(false);
        setConsumableForm({
          category: 'Kabel FO',
          name: '',
          quantity: 0,
          unit: 'pcs',
          minStockLevel: 5,
        });
        loadConsumables();
        loadLogs();
      } else {
        const data = await res.json();
        alert(`Gagal: ${data.error || 'Terjadi kesalahan'}`);
      }
    } catch {
      alert('Gagal menambahkan item.');
    }
  };

  // A second click would save twice.
  const busy = useRef(false);
  const handleAdjustConsumable = async () => {
    if (!selectedConsumable) return;
    if (busy.current) return;
    busy.current = true;
    try {
      const res = await apiFetch(`/api/inventory/consumables/${selectedConsumable.id}/adjust`, {
        method: 'POST',
        body: JSON.stringify({
          quantityChange: adjustForm.quantityChange,
          action: adjustForm.action,
          reason: adjustForm.reason,
        }),
      });

      if (res.ok) {
        setShowAdjustConsumableModal(false);
        setAdjustForm({
          quantityChange: '',
          action: 'CONSUMED',
          reason: '',
        });
        loadConsumables();
        loadLogs();
      } else {
        const data = await res.json();
        alert(`Gagal melakukan penyesuaian: ${data.error || 'Terjadi kesalahan'}`);
      }
    } catch {
      alert('Gagal menyesuaikan stok.');
    } finally {
      busy.current = false;
    }
  };

  const handleBorrowDevice = async () => {
    if (!selectedDevice) return;
    try {
      const res = await apiFetch('/api/inventory/movement/borrow', {
        method: 'POST',
        body: JSON.stringify({
          deviceIds: [selectedDevice.id],
          staffId: borrowForm.staffId,
          description: borrowForm.description,
        }),
      });

      if (res.ok) {
        setShowBorrowModal(false);
        setBorrowForm({ staffId: '', description: '' });
        loadDevices();
        loadLogs();
      } else {
        const data = await res.json();
        alert(`Gagal: ${data.error || 'Terjadi kesalahan'}`);
      }
    } catch {
      alert('Gagal memproses peminjaman.');
    }
  };

  const handleInstallDevice = async () => {
    if (!selectedDevice && installForm.useConsumables.length === 0) {
      alert('Pilih perangkat atau consumable yang ingin dipasang.');
      return;
    }

    try {
      const res = await apiFetch('/api/inventory/movement/install', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: selectedDevice?.id || null,
          customerId: installForm.customerId,
          consumables: installForm.useConsumables.map(c => ({
            consumableId: c.consumableId,
            quantity: c.quantity,
          })),
          description: installForm.description,
        }),
      });

      if (res.ok) {
        setShowInstallModal(false);
        setInstallForm({ customerId: '', useConsumables: [], description: '' });
        loadDevices();
        loadConsumables();
        loadLogs();
      } else {
        const data = await res.json();
        alert(`Gagal: ${data.error || 'Terjadi kesalahan'}`);
      }
    } catch {
      alert('Gagal memproses pemasangan.');
    }
  };

  const handleReturnDevice = async () => {
    if (!selectedDevice) return;
    try {
      const res = await apiFetch('/api/inventory/movement/return', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: selectedDevice.id,
          targetStatus: returnForm.targetStatus,
          description: returnForm.description,
        }),
      });

      if (res.ok) {
        setShowReturnModal(false);
        setReturnForm({ targetStatus: 'AVAILABLE', description: '' });
        loadDevices();
        loadLogs();
      } else {
        const data = await res.json();
        alert(`Gagal: ${data.error || 'Terjadi kesalahan'}`);
      }
    } catch {
      alert('Gagal memproses pengembalian.');
    }
  };

  const handleConfirmHandover = async (deviceId: string) => {
    if (!confirm('Apakah Anda yakin ingin mengonfirmasi serah terima perangkat ini?')) return;
    try {
      const res = await apiFetch('/api/inventory/movement/handover-confirm', {
        method: 'POST',
        body: JSON.stringify({ deviceId }),
      });
      if (res.ok) {
        loadDevices();
        loadLogs();
      } else {
        const data = await res.json();
        alert(`Gagal konfirmasi: ${data.error || 'Terjadi kesalahan'}`);
      }
    } catch {
      alert('Gagal memproses konfirmasi.');
    }
  };

  const openEditDevice = (dev: Device) => {
    setSelectedDevice(dev);
    setEditDeviceForm({
      id: dev.id,
      category: dev.category,
      brand: dev.brand,
      model: dev.model,
      sn: dev.sn,
      macAddress: dev.macAddress || '',
      status: dev.status,
      supplier: dev.supplier || '',
      purchaseDate: dev.purchaseDate ? dateInputValue(dev.purchaseDate) : '',
      warrantyExpiry: dev.warrantyExpiry ? dateInputValue(dev.warrantyExpiry) : '',
      notes: dev.notes || '',
    });
    setShowEditDeviceModal(true);
  };

  // Filters
  const filteredDevices = devices.filter(d => {
    const query = searchQuery.toLowerCase();
    const matchesSearch =
      d.sn.toLowerCase().includes(query) ||
      (d.macAddress && d.macAddress.toLowerCase().includes(query)) ||
      d.brand.toLowerCase().includes(query) ||
      d.model.toLowerCase().includes(query);
    const matchesCategory = filterCategory === '' || d.category === filterCategory;
    const matchesStatus = filterStatus === '' || d.status === filterStatus;
    return matchesSearch && matchesCategory && matchesStatus;
  });

  const filteredConsumables = consumables.filter(c => {
    const query = searchQuery.toLowerCase();
    const matchesSearch = c.name.toLowerCase().includes(query);
    const matchesCategory = filterCategory === '' || c.category === filterCategory;
    return matchesSearch && matchesCategory;
  });

  const filteredLogs = logs.filter(l => {
    const query = searchQuery.toLowerCase();
    return (
      l.description.toLowerCase().includes(query) ||
      l.actor.name.toLowerCase().includes(query) ||
      (l.deviceAsset && l.deviceAsset.sn.toLowerCase().includes(query)) ||
      (l.consumable && l.consumable.name.toLowerCase().includes(query))
    );
  });

  // Stats
  const deviceStats = {
    total: devices.length,
    available: devices.filter(d => d.status === 'AVAILABLE').length,
    borrowed: devices.filter(d => d.status === 'BORROWED').length,
    installed: devices.filter(d => d.status === 'INSTALLED').length,
    pendingHandover: devices.filter(d => d.status === 'PENDING_HANDOVER').length,
    damaged: devices.filter(d => d.status === 'DAMAGED').length,
  };

  const consumableStats = {
    totalItems: consumables.length,
    lowStock: consumables.filter(c => c.quantity <= c.minStockLevel).length,
  };

  // Buttons for actions the server would refuse are not shown.
  const [viewer, setViewer] = useState<ReturnType<typeof getUser>>(null);
  const canManage = can(viewer, Action.MANAGE_INVENTORY);
  const canUse = can(viewer, Action.USE_INVENTORY);

  const reloadOnInitData = useEffectEvent(() => {
    setViewer(getUser());
    initData();
  });
  useEffect(() => afterEffect(reloadOnInitData), [initData]);

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* Settings Panel & Stats Overview */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '15px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div className="badge badge-online" style={{ padding: '6px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 600 }}>
            📦 Inventory Management
          </div>
        </div>
        
        {tenantSettings && can(viewer, Action.MANAGE_SETTINGS) && (
          <div className="card" style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '12px', margin: 0 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={tenantSettings.requireAssetHandover}
                onChange={handleToggleHandover}
                style={{ width: '16px', height: '16px', accentColor: 'var(--primary)' }}
              />
              <span>Wajib Konfirmasi Serah Terima Teknisi</span>
            </label>
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="kpi-grid">
        {[
          { label: 'Total Perangkat', value: deviceStats.total, color: 'var(--primary)', icon: '🔌' },
          { label: 'Tersedia di Gudang', value: deviceStats.available, color: 'var(--success)', icon: '🏢' },
          { label: 'Dipinjam (Teknisi)', value: deviceStats.borrowed + deviceStats.pendingHandover, color: 'var(--warning-text)', icon: '👷' },
          { label: 'Perangkat Rusak', value: deviceStats.damaged, color: 'var(--danger)', icon: '⚠️' },
          { label: 'Stok Kuantitas Menipis', value: consumableStats.lowStock, color: 'var(--danger)', icon: '📉' },
        ].map(s => (
          <div className="kpi-card" key={s.label} style={{ '--kpi-color': s.color, padding: '16px 20px' } as React.CSSProperties}>
            <div className="kpi-info" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
              <div>
                <div className="kpi-label">{s.label}</div>
                <div className="kpi-value" style={{ fontSize: '24px', fontWeight: 800, marginTop: '4px' }}>{s.value}</div>
              </div>
              <div style={{ fontSize: '28px', opacity: 0.8 }}>{s.icon}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Navigation Tabs */}
      <div className="tabs" style={{ display: 'flex', gap: '10px', borderBottom: '1px solid var(--border)', paddingBottom: '10px' }}>
        {[
          { id: 'devices', label: 'Perangkat (SN)', icon: '🔌' },
          { id: 'consumables', label: 'Barang Kuantitas (Consumable)', icon: '🎚️' },
          { id: 'logs', label: 'Log Pergerakan Aset', icon: '📜' },
        ].map(t => (
          <button
            key={t.id}
            className={`btn ${activeTab === t.id ? 'btn-primary' : 'btn-ghost'}`}
            style={{ borderRadius: '8px', padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '6px' }}
            onClick={() => {
              setActiveTab(t.id as typeof activeTab);
              setSearchQuery('');
              setFilterCategory('');
              setFilterStatus('');
            }}
          >
            <span>{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* Toolbar */}
      <div className="toolbar" style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
        <div className="toolbar-search" style={{ position: 'relative', flex: 1, minWidth: '240px' }}>
          <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }}>🔍</span>
          <input
            className="form-input"
            placeholder={
              activeTab === 'devices'
                ? 'Cari SN, MAC, Merek atau Model...'
                : activeTab === 'consumables'
                ? 'Cari nama barang...'
                : 'Cari deskripsi, aktor, atau SN...'
            }
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            style={{ paddingLeft: '36px', width: '100%' }}
          />
        </div>

        {activeTab === 'devices' && (
          <>
            <select
              className="form-select"
              style={{ width: '160px' }}
              value={filterCategory}
              onChange={e => setFilterCategory(e.target.value)}
            >
              <option value="">Semua Kategori</option>
              <option value="ONT">ONT (Modem)</option>
              <option value="Router">Router Wi-Fi</option>
              <option value="OLT">OLT</option>
              <option value="Switch">Switch Hub</option>
              <option value="Lainnya">Lain-lain</option>
            </select>

            <select
              className="form-select"
              style={{ width: '160px' }}
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
            >
              <option value="">Semua Status</option>
              <option value="AVAILABLE">Tersedia (Gudang)</option>
              <option value="PENDING_HANDOVER">Menunggu Handover</option>
              <option value="BORROWED">Dipinjam Teknisi</option>
              <option value="INSTALLED">Terpasang Pelanggan</option>
              <option value="DAMAGED">Rusak</option>
              <option value="IN_REPAIR">Dalam Perbaikan</option>
            </select>

            {canManage && (
              <button className="btn btn-primary" onClick={() => setShowAddDeviceModal(true)}>
                + Tambah Perangkat
              </button>
            )}
          </>
        )}

        {activeTab === 'consumables' && (
          <>
            <select
              className="form-select"
              style={{ width: '160px' }}
              value={filterCategory}
              onChange={e => setFilterCategory(e.target.value)}
            >
              <option value="">Semua Kategori</option>
              <option value="Kabel FO">Kabel FO</option>
              <option value="Splitter">Splitter</option>
              <option value="Konektor">Konektor</option>
              <option value="Aksesoris">Aksesoris & Tiang</option>
              <option value="Lainnya">Lain-lain</option>
            </select>

            {canManage && (
              <button className="btn btn-primary" onClick={() => setShowAddConsumableModal(true)}>
                + Tambah Barang Baru
              </button>
            )}
          </>
        )}
      </div>

      {/* Main Table / Grid Content */}
      {loading ? (
        <div className="text-center text-muted" style={{ padding: '80px' }}>
          Memuat data inventaris...
        </div>
      ) : activeTab === 'devices' ? (
        filteredDevices.length === 0 ? (
          <div className="card text-center text-muted" style={{ padding: '60px' }}>
            <div style={{ fontSize: '32px', marginBottom: '12px' }}>🔌</div>
            <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>Belum Ada Data Perangkat</div>
            <p className="text-sm" style={{ margin: '8px 0 16px 0' }}>
              Masukkan stok perangkat ber-Serial Number (ONT, Router, Switch, dll).
            </p>
          </div>
        ) : (
          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Kategori</th>
                  <th>Merek & Model</th>
                  <th>Serial Number</th>
                  <th>MAC Address</th>
                  <th>Status</th>
                  <th>Pemilik / Lokasi</th>
                  <th>Garansi</th>
                  <th style={{ width: '180px' }}>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {filteredDevices.map(d => (
                  <tr key={d.id}>
                    <td>
                      <span className="badge badge-info">{d.category}</span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>
                        {d.brand} {d.model}
                      </div>
                    </td>
                    <td>
                      <code style={{ fontSize: '13px', fontWeight: 600 }}>{d.sn}</code>
                    </td>
                    <td>{d.macAddress ? <code style={{ fontSize: '12px' }}>{d.macAddress}</code> : '-'}</td>
                    <td>
                      <span
                        className={`badge badge-${
                          d.status === 'AVAILABLE'
                            ? 'online'
                            : d.status === 'PENDING_HANDOVER'
                            ? 'warning'
                            : d.status === 'BORROWED'
                            ? 'offline'
                            : d.status === 'INSTALLED'
                            ? 'active'
                            : 'nonaktif'
                        }`}
                        style={{ textTransform: 'uppercase', fontSize: '10px' }}
                      >
                        {d.status === 'PENDING_HANDOVER' ? 'WAIT HANDOVER' : d.status}
                      </span>
                    </td>
                    <td>
                      {d.status === 'INSTALLED' && d.customer ? (
                        <div className="text-sm">
                          👤 Pelanggan: <span style={{ fontWeight: 600 }}>{d.customer.name}</span>
                        </div>
                      ) : d.status === 'BORROWED' && d.staff ? (
                        <div className="text-sm">
                          👷 Teknisi: <span style={{ fontWeight: 600 }}>{d.staff.name}</span>
                        </div>
                      ) : d.status === 'PENDING_HANDOVER' && d.staff ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          <div className="text-xs text-muted">Dikirim ke {d.staff.name}</div>
                          {canUse && (
                            <button
                              className="btn btn-primary btn-xs"
                              onClick={() => handleConfirmHandover(d.id)}
                              style={{ padding: '2px 6px', fontSize: '10px' }}
                            >
                              ✓ Konfirmasi Terima
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-muted text-xs">🏢 Gudang Utama</span>
                      )}
                    </td>
                    <td className="text-xs">
                      {d.warrantyExpiry ? (
                        <span
                          style={{
                            color: new Date(d.warrantyExpiry) < new Date() ? 'var(--danger)' : 'var(--success)',
                            fontWeight: 600,
                          }}
                        >
                          {new Date(d.warrantyExpiry) < new Date() ? 'Habis' : formatDate(d.warrantyExpiry)}
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {canManage && d.status === 'AVAILABLE' && (
                          <button
                            className="btn btn-ghost btn-xs"
                            onClick={() => {
                              setSelectedDevice(d);
                              setBorrowForm({ staffId: '', description: '' }); // nothing left from a cancelled one
                              setShowBorrowModal(true);
                            }}
                            title="Pinjamkan ke Teknisi"
                          >
                            📦 Pinjam
                          </button>
                        )}
                        {canUse && (d.status === 'AVAILABLE' || d.status === 'BORROWED') && (
                          <button
                            className="btn btn-ghost btn-xs"
                            onClick={() => {
                              setSelectedDevice(d);
                              setInstallForm({ customerId: '', useConsumables: [], description: '' });
                              setShowInstallModal(true);
                            }}
                            title="Pasang di Pelanggan"
                          >
                            🔧 Pasang
                          </button>
                        )}
                        {canUse && (d.status === 'BORROWED' || d.status === 'INSTALLED' || d.status === 'DAMAGED') && (
                          <button
                            className="btn btn-ghost btn-xs"
                            onClick={() => {
                              setSelectedDevice(d);
                              setReturnForm({ targetStatus: 'AVAILABLE', description: '' });
                              setShowReturnModal(true);
                            }}
                            title="Tarik / Kembalikan"
                          >
                            🔄 Tarik
                          </button>
                        )}
                        {canManage && (
                          <>
                            <button
                              className="btn btn-ghost btn-xs btn-icon"
                              onClick={() => openEditDevice(d)}
                              title="Edit Detail"
                            >
                              ✏️
                            </button>
                            <button
                              className="btn btn-ghost btn-xs btn-icon"
                              onClick={() => handleDeleteDevice(d.id, `${d.brand} ${d.model}`)}
                              title="Hapus"
                            >
                              🗑️
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : activeTab === 'consumables' ? (
        filteredConsumables.length === 0 ? (
          <div className="card text-center text-muted" style={{ padding: '60px' }}>
            <div style={{ fontSize: '32px', marginBottom: '12px' }}>🎚️</div>
            <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>Belum Ada Data Barang Kuantitas</div>
            <p className="text-sm" style={{ margin: '8px 0 16px 0' }}>
              Masukkan stok barang habis pakai seperti Kabel FO (meter), Splitter (pcs), RJ45, dll.
            </p>
          </div>
        ) : (
          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Kategori</th>
                  <th>Nama Barang</th>
                  <th>Stok Saat Ini</th>
                  <th>Batas Minimum Alert</th>
                  <th>Status Stok</th>
                  <th style={{ width: '140px' }}>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {filteredConsumables.map(c => {
                  const isLow = c.quantity <= c.minStockLevel;
                  return (
                    <tr key={c.id}>
                      <td>
                        <span className="badge badge-info">{c.category}</span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>{c.name}</div>
                      </td>
                      <td style={{ fontWeight: 700, fontSize: '15px' }}>
                        {c.quantity} {c.unit}
                      </td>
                      <td className="text-muted">
                        {c.minStockLevel} {c.unit}
                      </td>
                      <td>
                        {isLow ? (
                          <span className="badge badge-nonaktif" style={{ fontWeight: 'bold' }}>
                            ⚠️ STOK MENIPIS
                          </span>
                        ) : (
                          <span className="badge badge-online">✓ AMAN</span>
                        )}
                      </td>
                      <td>
                        {canManage && (
                          <button
                            className="btn btn-ghost btn-xs"
                            onClick={() => {
                              setSelectedConsumable(c);
                              setAdjustForm({ quantityChange: '', action: 'CONSUMED', reason: '' });
                              setShowAdjustConsumableModal(true);
                            }}
                          >
                            ⚙️ Sesuaikan Stok
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : filteredLogs.length === 0 ? (
        <div className="card text-center text-muted" style={{ padding: '60px' }}>
          <div style={{ fontSize: '32px', marginBottom: '12px' }}>📜</div>
          <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>Belum Ada Riwayat Aktivitas</div>
          <p className="text-sm" style={{ margin: '8px 0 16px 0' }}>
            Seluruh mutasi keluar masuk barang akan terekam secara otomatis di sini.
          </p>
        </div>
      ) : (
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Tipe Aset</th>
                <th>Tindakan</th>
                <th>Aset / Barang</th>
                <th>Petugas (Aktor)</th>
                <th>Keterangan Aktivitas</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.map(l => (
                <tr key={l.id}>
                  <td className="text-xs text-muted" title={formatDateTime(l.createdAt)}>
                    {timeAgo(l.createdAt)}
                  </td>
                  <td>
                    <span className={`badge badge-${l.assetType === 'DEVICE' ? 'online' : 'info'}`}>
                      {l.assetType}
                    </span>
                  </td>
                  <td>
                    <span className="badge badge-warning" style={{ fontSize: '10px', textTransform: 'uppercase' }}>
                      {l.action}
                    </span>
                  </td>
                  <td>
                    {l.deviceAsset ? (
                      <div>
                        {l.deviceAsset.brand} (SN: <code>{l.deviceAsset.sn}</code>)
                      </div>
                    ) : l.consumable ? (
                      <div>
                        {l.consumable.name} (Stok: {l.quantityChange})
                      </div>
                    ) : (
                      '-'
                    )}
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{l.actor?.name || 'Sistem'}</div>
                    <div className="text-xs text-muted">{l.actor?.role}</div>
                  </td>
                  <td className="text-sm" style={{ whiteSpace: 'normal', maxWidth: '300px' }}>
                    {l.description}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL: Add Device */}
      {showAddDeviceModal && (
        <div className="modal-overlay" onClick={() => setShowAddDeviceModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '600px', width: '95%' }}>
            <div className="modal-header">
              <h3>Registrasi Perangkat Baru</h3>
              <button className="modal-close" onClick={() => setShowAddDeviceModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              
              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Kategori Perangkat *</label>
                  <select
                    className="form-select"
                    value={deviceForm.category}
                    onChange={e => setDeviceForm({ ...deviceForm, category: e.target.value })}
                  >
                    <option value="ONT">ONT (Modem Pelanggan)</option>
                    <option value="Router">Router Wi-Fi</option>
                    <option value="OLT">OLT</option>
                    <option value="Switch">Switch Hub</option>
                    <option value="Lainnya">Lain-lain</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Merek *</label>
                  <input
                    className="form-input"
                    value={deviceForm.brand}
                    onChange={e => setDeviceForm({ ...deviceForm, brand: e.target.value })}
                    placeholder="Contoh: ZTE, Fiberhome"
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Model / Tipe *</label>
                  <input
                    className="form-input"
                    value={deviceForm.model}
                    onChange={e => setDeviceForm({ ...deviceForm, model: e.target.value })}
                    placeholder="Contoh: F609, HG6243C"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Mac Address (Opsional untuk single)</label>
                  <input
                    className="form-input"
                    value={deviceForm.macAddress}
                    onChange={e => setDeviceForm({ ...deviceForm, macAddress: e.target.value })}
                    placeholder="Contoh: AA:BB:CC:11:22:33"
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Serial Number * (Pisahkan dengan koma atau baris baru untuk bulk import)</label>
                <textarea
                  className="form-input"
                  style={{ minHeight: '80px', resize: 'vertical', fontFamily: 'var(--font-mono)' }}
                  value={deviceForm.sns}
                  onChange={e => setDeviceForm({ ...deviceForm, sns: e.target.value })}
                  placeholder="ZTEG123456&#10;ZTEG123457&#10;ZTEG123458"
                />
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Tanggal Pembelian</label>
                  <input
                    className="form-input"
                    type="date"
                    value={deviceForm.purchaseDate}
                    onChange={e => setDeviceForm({ ...deviceForm, purchaseDate: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Batas Garansi</label>
                  <input
                    className="form-input"
                    type="date"
                    value={deviceForm.warrantyExpiry}
                    onChange={e => setDeviceForm({ ...deviceForm, warrantyExpiry: e.target.value })}
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Supplier / Vendor</label>
                  <input
                    className="form-input"
                    value={deviceForm.supplier}
                    onChange={e => setDeviceForm({ ...deviceForm, supplier: e.target.value })}
                    placeholder="Contoh: PT. Fiber Utama"
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Catatan Tambahan</label>
                <textarea
                  className="form-input"
                  style={{ minHeight: '50px', resize: 'vertical' }}
                  value={deviceForm.notes}
                  onChange={e => setDeviceForm({ ...deviceForm, notes: e.target.value })}
                  placeholder="Keterangan kondisi fisik, kelengkapan adaptor, dll."
                />
              </div>

            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn btn-ghost" onClick={() => setShowAddDeviceModal(false)}>Batal</button>
              <button
                className="btn btn-primary"
                onClick={handleAddDevice}
                disabled={!deviceForm.brand || !deviceForm.model || !deviceForm.sns}
              >
                Simpan Perangkat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Edit Device */}
      {showEditDeviceModal && (
        <div className="modal-overlay" onClick={() => setShowEditDeviceModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '600px', width: '95%' }}>
            <div className="modal-header">
              <h3>Edit Detail Perangkat</h3>
              <button className="modal-close" onClick={() => setShowEditDeviceModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              
              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Kategori Perangkat *</label>
                  <select
                    className="form-select"
                    value={editDeviceForm.category}
                    onChange={e => setEditDeviceForm({ ...editDeviceForm, category: e.target.value })}
                  >
                    <option value="ONT">ONT (Modem Pelanggan)</option>
                    <option value="Router">Router Wi-Fi</option>
                    <option value="OLT">OLT</option>
                    <option value="Switch">Switch Hub</option>
                    <option value="Lainnya">Lain-lain</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Merek *</label>
                  <input
                    className="form-input"
                    value={editDeviceForm.brand}
                    onChange={e => setEditDeviceForm({ ...editDeviceForm, brand: e.target.value })}
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Model / Tipe *</label>
                  <input
                    className="form-input"
                    value={editDeviceForm.model}
                    onChange={e => setEditDeviceForm({ ...editDeviceForm, model: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Status Perangkat</label>
                  <select
                    className="form-select"
                    value={editDeviceForm.status}
                    onChange={e => setEditDeviceForm({ ...editDeviceForm, status: e.target.value })}
                  >
                    <option value="AVAILABLE">Tersedia (Gudang)</option>
                    <option value="PENDING_HANDOVER">Menunggu Handover</option>
                    <option value="BORROWED">Dipinjam Teknisi</option>
                    <option value="INSTALLED">Terpasang Pelanggan</option>
                    <option value="DAMAGED">Rusak</option>
                    <option value="IN_REPAIR">Dalam Perbaikan</option>
                  </select>
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Serial Number *</label>
                  <input
                    className="form-input"
                    value={editDeviceForm.sn}
                    onChange={e => setEditDeviceForm({ ...editDeviceForm, sn: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Mac Address</label>
                  <input
                    className="form-input"
                    value={editDeviceForm.macAddress}
                    onChange={e => setEditDeviceForm({ ...editDeviceForm, macAddress: e.target.value })}
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Tanggal Pembelian</label>
                  <input
                    className="form-input"
                    type="date"
                    value={editDeviceForm.purchaseDate}
                    onChange={e => setEditDeviceForm({ ...editDeviceForm, purchaseDate: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Batas Garansi</label>
                  <input
                    className="form-input"
                    type="date"
                    value={editDeviceForm.warrantyExpiry}
                    onChange={e => setEditDeviceForm({ ...editDeviceForm, warrantyExpiry: e.target.value })}
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Supplier / Vendor</label>
                <input
                  className="form-input"
                  value={editDeviceForm.supplier}
                  onChange={e => setEditDeviceForm({ ...editDeviceForm, supplier: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Catatan</label>
                <textarea
                  className="form-input"
                  style={{ minHeight: '60px', resize: 'vertical' }}
                  value={editDeviceForm.notes}
                  onChange={e => setEditDeviceForm({ ...editDeviceForm, notes: e.target.value })}
                />
              </div>

            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn btn-ghost" onClick={() => setShowEditDeviceModal(false)}>Batal</button>
              <button
                className="btn btn-primary"
                onClick={handleEditDevice}
                disabled={!editDeviceForm.brand || !editDeviceForm.model || !editDeviceForm.sn}
              >
                Simpan Perubahan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Borrow Device */}
      {showBorrowModal && selectedDevice && (
        <div className="modal-overlay" onClick={() => setShowBorrowModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '450px', width: '90%' }}>
            <div className="modal-header">
              <h3>Peminjaman Aset oleh Teknisi</h3>
              <button className="modal-close" onClick={() => setShowBorrowModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <p className="text-sm">
                Serahkan perangkat <strong>{selectedDevice.brand} {selectedDevice.model}</strong> (SN: {selectedDevice.sn}) ke karyawan/teknisi:
              </p>

              <div className="form-group">
                <label className="form-label">Pilih Karyawan / Teknisi *</label>
                <select
                  className="form-select"
                  value={borrowForm.staffId}
                  onChange={e => setBorrowForm({ ...borrowForm, staffId: e.target.value })}
                >
                  <option value="">-- Pilih Staf --</option>
                  {staffList.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.role})
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Catatan Tambahan</label>
                <textarea
                  className="form-input"
                  style={{ minHeight: '60px' }}
                  value={borrowForm.description}
                  onChange={e => setBorrowForm({ ...borrowForm, description: e.target.value })}
                  placeholder="Tujuan penyerahan alat, pemeliharaan, atau install..."
                />
              </div>

              {tenantSettings?.requireAssetHandover && (
                <div className="badge badge-warning text-xs" style={{ padding: '8px', borderRadius: '6px' }}>
                  📢 Konfirmasi aktif: Perangkat akan masuk status &apos;Menunggu Handover&apos; sampai teknisi mengklik terima.
                </div>
              )}
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn btn-ghost" onClick={() => setShowBorrowModal(false)}>Batal</button>
              <button className="btn btn-primary" onClick={handleBorrowDevice} disabled={!borrowForm.staffId}>
                Pinjamkan Perangkat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Install Device & Consumables */}
      {showInstallModal && (
        <div className="modal-overlay" onClick={() => setShowInstallModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '520px', width: '90%' }}>
            <div className="modal-header">
              <h3>Pemasangan Layanan ke Pelanggan</h3>
              <button className="modal-close" onClick={() => setShowInstallModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              
              {selectedDevice ? (
                <div style={{ background: 'rgba(255,255,255,0.05)', padding: '10px', borderRadius: '6px' }}>
                  <div className="text-xs text-muted">Perangkat yang dipasang:</div>
                  <strong style={{ color: 'var(--primary)' }}>
                    {selectedDevice.brand} {selectedDevice.model}
                  </strong>{' '}
                  (SN: {selectedDevice.sn})
                </div>
              ) : (
                <div className="text-sm text-warning">
                  * Memasang material kuantitas saja (tanpa ONT/Router baru).
                </div>
              )}

              <div className="form-group">
                <label className="form-label">Pilih Pelanggan Layanan *</label>
                <select
                  className="form-select"
                  value={installForm.customerId}
                  onChange={e => setInstallForm({ ...installForm, customerId: e.target.value })}
                >
                  <option value="">-- Pilih Pelanggan --</option>
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Consumables addition block */}
              <div className="form-group">
                <label className="form-label">Pakai Barang Habis Pakai (Consumable)</label>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                  <select
                    className="form-select"
                    id="consumableSelect"
                    defaultValue=""
                    style={{ flex: 1 }}
                  >
                    <option value="">-- Pilih Barang --</option>
                    {consumables
                      .filter(c => c.quantity > 0)
                      .map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name} (Stok: {c.quantity} {c.unit})
                        </option>
                      ))}
                  </select>
                  <input
                    type="number"
                    id="consumableQty"
                    className="form-input"
                    placeholder="Qty"
                    style={{ width: '80px' }}
                    min="1"
                  />
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      const sel = document.getElementById('consumableSelect') as HTMLSelectElement;
                      const qtyInp = document.getElementById('consumableQty') as HTMLInputElement;
                      const cId = sel?.value;
                      const qty = parseFloat(qtyInp?.value || '0');
                      if (!cId || qty <= 0) return;

                      const item = consumables.find(c => c.id === cId);
                      if (!item) return;

                      if (item.quantity < qty) {
                        alert(`Stok tidak cukup (Maksimal ${item.quantity} ${item.unit})`);
                        return;
                      }

                      // Check if already added
                      const existIdx = installForm.useConsumables.findIndex(x => x.consumableId === cId);
                      if (existIdx > -1) {
                        const newArr = [...installForm.useConsumables];
                        newArr[existIdx].quantity = qty;
                        setInstallForm({ ...installForm, useConsumables: newArr });
                      } else {
                        setInstallForm({
                          ...installForm,
                          useConsumables: [
                            ...installForm.useConsumables,
                            { consumableId: cId, quantity: qty, name: item.name, unit: item.unit },
                          ],
                        });
                      }

                      sel.value = '';
                      qtyInp.value = '';
                    }}
                  >
                    + Tambah
                  </button>
                </div>

                {installForm.useConsumables.length > 0 && (
                  <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: '6px', padding: '10px' }}>
                    <div className="text-xs text-muted" style={{ marginBottom: '6px' }}>Daftar Pemakaian Material:</div>
                    <ul style={{ margin: 0, paddingLeft: '16px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {installForm.useConsumables.map((c, i) => (
                        <li key={c.consumableId} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                          <span>
                            {c.name} ({c.quantity} {c.unit})
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs text-danger"
                            style={{ padding: '0 4px', border: 'none' }}
                            onClick={() => {
                              const newArr = installForm.useConsumables.filter((_, idx) => idx !== i);
                              setInstallForm({ ...installForm, useConsumables: newArr });
                            }}
                          >
                            Hapus
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="form-group">
                <label className="form-label">Catatan Instalasi</label>
                <textarea
                  className="form-input"
                  style={{ minHeight: '60px' }}
                  value={installForm.description}
                  onChange={e => setInstallForm({ ...installForm, description: e.target.value })}
                  placeholder="Keterangan pemasangan, ODP port, detail lokasi..."
                />
              </div>

            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn btn-ghost" onClick={() => setShowInstallModal(false)}>Batal</button>
              <button
                className="btn btn-primary"
                onClick={handleInstallDevice}
                disabled={!installForm.customerId}
              >
                Selesaikan Pemasangan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Return/Tarik Device */}
      {showReturnModal && selectedDevice && (
        <div className="modal-overlay" onClick={() => setShowReturnModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '450px', width: '90%' }}>
            <div className="modal-header">
              <h3>Tarik / Pengembalian Perangkat</h3>
              <button className="modal-close" onClick={() => setShowReturnModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <p className="text-sm">
                Menarik kembali perangkat <strong>{selectedDevice.brand} {selectedDevice.model}</strong> (SN: {selectedDevice.sn}) ke gudang logistik.
              </p>

              <div className="form-group">
                <label className="form-label">Kondisi / Status Tujuan Perangkat *</label>
                <select
                  className="form-select"
                  value={returnForm.targetStatus}
                  onChange={e => setReturnForm({ ...returnForm, targetStatus: e.target.value })}
                >
                  <option value="AVAILABLE">Bagus / Siap Dipakai Kembali (AVAILABLE)</option>
                  <option value="DAMAGED">Rusak / Bermasalah (DAMAGED)</option>
                  <option value="IN_REPAIR">Masuk Perbaikan / Service Vendor (IN_REPAIR)</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Alasan Penarikan / Deskripsi</label>
                <textarea
                  className="form-input"
                  style={{ minHeight: '60px' }}
                  value={returnForm.description}
                  onChange={e => setReturnForm({ ...returnForm, description: e.target.value })}
                  placeholder="Sebab dilepas (misal: pelanggan putus langganan, ONT tersambar petir)..."
                />
              </div>

            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn btn-ghost" onClick={() => setShowReturnModal(false)}>Batal</button>
              <button className="btn btn-primary" onClick={handleReturnDevice}>
                Konfirmasi Penarikan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Add Consumable */}
      {showAddConsumableModal && (
        <div className="modal-overlay" onClick={() => setShowAddConsumableModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '480px', width: '90%' }}>
            <div className="modal-header">
              <h3>Tambah Barang Kuantitas Baru</h3>
              <button className="modal-close" onClick={() => setShowAddConsumableModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              
              <div className="form-group">
                <label className="form-label">Kategori Barang *</label>
                <select
                  className="form-select"
                  value={consumableForm.category}
                  onChange={e => setConsumableForm({ ...consumableForm, category: e.target.value })}
                >
                  <option value="Kabel FO">Kabel FO (Dropcore, Preconn, dll)</option>
                  <option value="Splitter">Splitter</option>
                  <option value="Konektor">Konektor (Fast Connector, RJ45, dll)</option>
                  <option value="Aksesoris">Aksesoris & Tiang (S-hanger, klem, tiang besi)</option>
                  <option value="Lainnya">Lain-lain</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Nama Barang *</label>
                <input
                  className="form-input"
                  value={consumableForm.name}
                  onChange={e => setConsumableForm({ ...consumableForm, name: e.target.value })}
                  placeholder="Contoh: Kabel Dropcore 1 Core Precon 150m"
                />
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Stok Awal *</label>
                  <input
                    className="form-input"
                    type="number"
                    value={consumableForm.quantity}
                    onChange={e => setConsumableForm({ ...consumableForm, quantity: parseFloat(e.target.value) || 0 })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Satuan Unit *</label>
                  <select
                    className="form-select"
                    value={consumableForm.unit}
                    onChange={e => setConsumableForm({ ...consumableForm, unit: e.target.value })}
                  >
                    <option value="pcs">pcs (buah)</option>
                    <option value="meter">meter</option>
                    <option value="roll">roll</option>
                    <option value="pack">pack</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Batas Minimum untuk Alert *</label>
                <input
                  className="form-input"
                  type="number"
                  value={consumableForm.minStockLevel}
                  onChange={e => setConsumableForm({ ...consumableForm, minStockLevel: parseFloat(e.target.value) || 0 })}
                  placeholder="Jika stok dibawah nilai ini, sistem memberi peringatan"
                />
              </div>

            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn btn-ghost" onClick={() => setShowAddConsumableModal(false)}>Batal</button>
              <button
                className="btn btn-primary"
                onClick={handleAddConsumable}
                disabled={!consumableForm.name || consumableForm.quantity < 0}
              >
                Simpan Barang
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Adjust Consumable */}
      {showAdjustConsumableModal && selectedConsumable && (
        <div className="modal-overlay" onClick={() => setShowAdjustConsumableModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '450px', width: '90%' }}>
            <div className="modal-header">
              <h3>Penyesuaian Stok / Stock Opname</h3>
              <button className="modal-close" onClick={() => setShowAdjustConsumableModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <p className="text-sm">
                Barang: <strong>{selectedConsumable.name}</strong><br />
                Stok saat ini: <strong>{selectedConsumable.quantity} {selectedConsumable.unit}</strong>
              </p>

              <div className="form-group">
                <label className="form-label">Aksi Perubahan *</label>
                <select
                  className="form-select"
                  value={adjustForm.action}
                  onChange={e => setAdjustForm({ ...adjustForm, action: e.target.value })}
                >
                  <option value="CONSUMED">Dipakai Kebutuhan Internal (CONSUMED)</option>
                  <option value="ADDED">Pembelian / Penambahan Stok (ADDED)</option>
                  <option value="ADJUSTED">Penyesuaian Selisih Fisik (ADJUSTED)</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Jumlah Perubahan Unit * (Gunakan tanda minus untuk mengurangi)</label>
                <input
                  type="number"
                  className="form-input"
                  placeholder="Misal: 10 atau -5"
                  value={adjustForm.quantityChange}
                  onChange={e => setAdjustForm({ ...adjustForm, quantityChange: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Alasan / Catatan Penyesuaian *</label>
                <textarea
                  className="form-input"
                  style={{ minHeight: '60px' }}
                  value={adjustForm.reason}
                  onChange={e => setAdjustForm({ ...adjustForm, reason: e.target.value })}
                  placeholder="Contoh: Stok opname berkala Juni 2026, restock suplai baru, dll."
                />
              </div>

            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn btn-ghost" onClick={() => setShowAdjustConsumableModal(false)}>Batal</button>
              <button
                className="btn btn-primary"
                onClick={handleAdjustConsumable}
                disabled={!adjustForm.quantityChange || !adjustForm.reason}
              >
                Simpan Penyesuaian
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
