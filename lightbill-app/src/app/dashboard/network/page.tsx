'use client';
import '../../tw.css';
import { useState, useEffect, useRef, useEffectEvent } from 'react';
import 'leaflet/dist/leaflet.css';
import { apiFetch, } from '@/lib/api';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as ChartTooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Network,
  MapPin,
  Plus,
  Trash2,
  Edit,
  Sliders,
  Search,
  AlertTriangle,
  CheckCircle,
  Database,
  RefreshCw,
  Server,
  X,
  Map,
  Activity,
  ChevronDown,
  ChevronRight,
  UserPlus,
  Info,
  List,
  Eye,
  ZoomIn,
  ZoomOut,
  Maximize2
} from 'lucide-react';
import { errorMessage } from '@/lib/errors';
import type { LatLngTuple, Map as LeafletMap } from 'leaflet';
import type { IpPool, LayoutLine, LayoutNode, NocRouter, NocStats, Odc, Odp, OdpCustomer, TopologyNode } from './types';



export default function NetworkDashboard() {
  const [activeTab, setActiveTab] = useState<'map' | 'tree' | 'manager' | 'noc' | 'ipam'>('map');
  
  // NOC Monitor State
  const [nocRouters, setNocRouters] = useState<NocRouter[]>([]);
  const [selectedRouterForNoc, setSelectedRouterForNoc] = useState<string>('');
  const [nocStats, setNocStats] = useState<NocStats | null>(null);
  // Router whose stats are on screen; loading is derived from a mismatch.
  const [nocStatsFor, setNocStatsFor] = useState<string | null>(null);
  const [pingTesting, setPingTesting] = useState(false);

  // IPAM Monitor State
  const [selectedRouterForIpam, setSelectedRouterForIpam] = useState<string>('');
  const [ipamPools, setIpamPools] = useState<IpPool[]>([]);
  const [ipamPoolsFor, setIpamPoolsFor] = useState<string | null>(null);


  
  // Data State
  const [odcs, setOdcs] = useState<Odc[]>([]);
  const [odps, setOdps] = useState<Odp[]>([]);
  const [independentCustomers, setIndependentCustomers] = useState<OdpCustomer[]>([]);
  const [topologyTree, setTopologyTree] = useState<TopologyNode | null>(null);
  
  // UI State
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  // Leaflet Map State & Refs
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<LeafletMap | null>(null);
  const leafletRef = useRef<typeof import('leaflet') | null>(null);
  const [isLeafletReady, setIsLeafletReady] = useState(false);

  // Tree interactive state
  const [collapsedNodes, setCollapsedNodes] = useState<Record<string, boolean>>({});
  const [treeSearch, setTreeSearch] = useState('');
  const [treeViewMode, setTreeViewMode] = useState<'list' | 'svg'>('svg');
  const [selectedTopologyNode, setSelectedTopologyNode] = useState<LayoutNode | null>(null);
  const [zoomScale, setZoomScale] = useState<number>(1.0);

  // Map interactive state
  const [mapSearch, setMapSearch] = useState('');
  const [mapFilterStatus, setMapFilterStatus] = useState<'all' | 'critical' | 'warning' | 'isolir'>('all');

  // Manager Forms State
  const [odcForm, setOdcForm] = useState({ id: '', name: '', location: '', lat: '', lng: '', capacity: '48', notes: '' });
  const [odpForm, setOdpForm] = useState({ id: '', name: '', odcId: '', location: '', lat: '', lng: '', capacity: '8', notes: '' });
  const [showOdcModal, setShowOdcModal] = useState(false);
  const [showOdpModal, setShowOdpModal] = useState(false);
  const [odcModalMode, setOdcModalMode] = useState<'create' | 'edit'>('create');
  const [odpModalMode, setOdpModalMode] = useState<'create' | 'edit'>('create');

  // Port Manager State
  const [selectedOdpForPorts, setSelectedOdpForPorts] = useState<Odp | null>(null);
  const [portActionModal, setPortActionModal] = useState<{ odpId: string; portNumber: number; currentCustomerId?: string; currentAttenuation?: number } | null>(null);
  const [selectedCustomerForPort, setSelectedCustomerForPort] = useState('');
  const [attenuationInput, setAttenuationInput] = useState('-19.0');

  // Leaflet is bundled with the app (no third-party script host), so the
  // map works offline on the NOC network and fits a strict CSP.
  useEffect(() => {
    let cancelled = false;
    import('leaflet').then((mod) => {
      if (cancelled) return;
      leafletRef.current = mod.default ?? mod;
      setIsLeafletReady(true);
    });
    return () => { cancelled = true; };
  }, []);

  // Fetch all network data
  const fetchData = async () => {
    try {
      // 1. Fetch Topology
      const topRes = await apiFetch('/api/network/topology');
      const topData = await topRes.json();
      if (topData.success) {
        setTopologyTree(topData.topologyTree);
        setIndependentCustomers(topData.independentCustomers || []);
      }

      // 2. Fetch ODC list
      const odcRes = await apiFetch('/api/network/odc');
      const odcData = await odcRes.json();
      if (odcData.success) {
        setOdcs(odcData.odcs);
      }

      // 3. Fetch ODP list
      const odpRes = await apiFetch('/api/network/odp');
      const odpData = await odpRes.json();
      if (odpData.success) {
        setOdps(odpData.odps);
      }

    } catch (err) {
      console.error(err);
      setError(errorMessage(err) || 'Gagal memuat data infrastruktur jaringan.');
    } finally {
      setLoading(false);
    }
  };

  const reloadData = () => {
    setLoading(true);
    setError(null);
    return fetchData();
  };

  const fetchNocRouters = async () => {
    try {
      const res = await apiFetch('/api/routers');
      if (res.ok) {
        const data = await res.json();
        setNocRouters(data);
        if (data.length > 0 && !selectedRouterForNoc) {
          setSelectedRouterForNoc(data[0].id);
        }
        if (data.length > 0 && !selectedRouterForIpam) {
          setSelectedRouterForIpam(data[0].id);
        }
      }
    } catch (err) {
      console.error('Gagal mengambil data router untuk NOC:', err);
    }
  };

  // Pure loaders: they return data and leave state updates to the caller,
  // so effects can apply results asynchronously (and ignore stale ones).
  const loadIpamPools = async (routerId: string): Promise<IpPool[] | null> => {
    try {
      const res = await apiFetch(`/api/routers/${routerId}/ip-pools`);
      const data = res.ok ? await res.json() : null;
      return data?.success ? data.pools || [] : null;
    } catch (err) {
      console.error('Gagal mengambil IP pools:', err);
      return null;
    }
  };

  const loadNocStats = async (routerId: string): Promise<NocStats | null> => {
    try {
      const res = await apiFetch(`/api/routers/${routerId}/ping-stats`);
      const data = res.ok ? await res.json() : null;
      return data?.success ? data : null;
    } catch (err) {
      console.error('Gagal mengambil stats NOC:', err);
      return null;
    }
  };

  const fetchIpamPools = async (routerId: string) => {
    const pools = await loadIpamPools(routerId);
    setIpamPools(pools ?? []);
    setIpamPoolsFor(routerId);
  };

  const fetchNocStats = async (routerId: string) => {
    const stats = await loadNocStats(routerId);
    setNocStats(stats);
    setNocStatsFor(routerId);
  };

  const handleTestPing = async () => {
    setPingTesting(true);
    try {
      const res = await apiFetch('/api/routers/ping', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setSuccess(`Pemeriksaan selesai: ${data.online} dari ${data.total} router online.`);
        await fetchNocRouters();
        if (selectedRouterForNoc) {
          await fetchNocStats(selectedRouterForNoc);
        }
        setTimeout(() => setSuccess(null), 3000);
      } else {
        setError('Gagal menjalankan sweep ping manual.');
      }
    } catch (err) {
      setError(errorMessage(err) || 'Gagal menjalankan sweep ping manual.');
    } finally {
      setPingTesting(false);
    }
  };

  const nocLoading = !!selectedRouterForNoc && nocStatsFor !== selectedRouterForNoc;
  const ipamLoading = !!selectedRouterForIpam && ipamPoolsFor !== selectedRouterForIpam;

  const loadInitial = useEffectEvent(() => Promise.all([fetchData(), fetchNocRouters()]));
  useEffect(() => {
    Promise.resolve().then(loadInitial);
  }, []);

  useEffect(() => {
    if (activeTab !== 'noc' || !selectedRouterForNoc) return;
    let stale = false;
    loadNocStats(selectedRouterForNoc).then((stats) => {
      if (stale) return;
      setNocStats(stats); // null on failure: never another router's numbers
      setNocStatsFor(selectedRouterForNoc);
    });
    return () => { stale = true; };
  }, [activeTab, selectedRouterForNoc]);

  useEffect(() => {
    if (activeTab !== 'ipam' || !selectedRouterForIpam) return;
    let stale = false;
    loadIpamPools(selectedRouterForIpam).then((pools) => {
      if (stale) return;
      setIpamPools(pools ?? []);
      setIpamPoolsFor(selectedRouterForIpam);
    });
    return () => { stale = true; };
  }, [activeTab, selectedRouterForIpam]);

  // Initializing Leaflet map
  const initMap = () => {
    if (!mapContainerRef.current || !leafletRef.current) return;

    const L = leafletRef.current;

    // Destroy existing map instance if any
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }

    // Set center based on ODC or default Jember coordinates
    const defaultCenter: LatLngTuple = [-8.1721, 113.7003];
    const mapCenter = odcs.length > 0 && odcs[0].lat && odcs[0].lng
      ? [odcs[0].lat, odcs[0].lng] as LatLngTuple
      : defaultCenter;

    const map = L.map(mapContainerRef.current, {
      center: mapCenter,
      zoom: 14,
      zoomControl: true,
      attributionControl: true,
    });

    // Dark Premium map layer matching our dashboard style
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
      subdomains: 'abcd',
      maxZoom: 20
    }).addTo(map);

    mapInstanceRef.current = map;

    // Dynamic marker generation with HSL colors
    const createCustomIcon = (colorClass: string, label: string, emoji: string) => {
      return L.divIcon({
        className: 'leaflet-custom-marker',
        html: `
          <div class="custom-marker-wrapper ${colorClass}">
            <div class="marker-pulse"></div>
            <div class="marker-dot">
              <span style="font-size: 14px;">${emoji}</span>
            </div>
            <span class="marker-label">${label}</span>
          </div>
        `,
        iconSize: [40, 40],
        iconAnchor: [20, 20],
        popupAnchor: [0, -20]
      });
    };

    // 1. Draw ODCs
    odcs.forEach(odc => {
      if (!odc.lat || !odc.lng) return;

      // Filter ODC based on search and status
      let matchesOdcSearch = true;
      if (mapSearch) {
        const query = mapSearch.toLowerCase();
        const odcSelfMatch = odc.name.toLowerCase().includes(query) || (odc.location && odc.location.toLowerCase().includes(query));
        const hasMatchingOdpOrCust = odps.some(odp => {
          if (odp.odcId !== odc.id) return false;
          const odpSelfMatch = odp.name.toLowerCase().includes(query);
          const hasCustMatch = odp.customers?.some((cust) => 
            cust.name.toLowerCase().includes(query) || 
            (cust.pppoeUser && cust.pppoeUser.toLowerCase().includes(query))
          );
          return odpSelfMatch || hasCustMatch;
        });
        matchesOdcSearch = odcSelfMatch || hasMatchingOdpOrCust;
      }

      let matchesOdcFilter = true;
      if (mapFilterStatus !== 'all') {
        const hasMatchingChild = odps.some(odp => {
          if (odp.odcId !== odc.id) return false;
          return odp.customers?.some((cust) => {
            const att = cust.attenuation ? Number(cust.attenuation) : 0;
            if (mapFilterStatus === 'critical') return att <= -27;
            if (mapFilterStatus === 'warning') return att <= -22;
            if (mapFilterStatus === 'isolir') return cust.status === 'isolir';
            return true;
          });
        });
        matchesOdcFilter = hasMatchingChild;
      }

      if (!matchesOdcSearch || !matchesOdcFilter) return;

      const odcIcon = createCustomIcon('odc-marker', odc.name, '🏢');
      
      const popupContent = `
        <div class="map-popup-card">
          <h4>🏢 ${odc.name}</h4>
          <p><strong>Lokasi:</strong> ${odc.location || '-'}</p>
          <p><strong>Kapasitas:</strong> ${odc.capacity} Core</p>
          <p><strong>Jumlah ODP:</strong> ${odc._count?.odps || 0} unit</p>
          ${odc.notes ? `<p class="notes">"${odc.notes}"</p>` : ''}
        </div>
      `;

      L.marker([odc.lat, odc.lng], { icon: odcIcon })
        .addTo(map)
        .bindPopup(popupContent);
    });

    // 2. Draw ODPs & Fiber Connection Lines
    odps.forEach(odp => {
      if (!odp.lat || !odp.lng) return;
      const odpPos: LatLngTuple = [odp.lat, odp.lng];

      // Determine statuses
      let hasCritical = false;
      let hasWarning = false;
      let hasIsolir = false;

      odp.customers?.forEach((cust) => {
        const att = cust.attenuation ? Number(cust.attenuation) : 0;
        if (att <= -27) {
          hasCritical = true;
        } else if (att <= -22) {
          hasWarning = true;
        }
        if (cust.status === 'isolir') {
          hasIsolir = true;
        }
      });

      // Filter based on status filter
      let matchesOdpFilter = true;
      if (mapFilterStatus !== 'all') {
        if (mapFilterStatus === 'critical') matchesOdpFilter = hasCritical;
        else if (mapFilterStatus === 'warning') matchesOdpFilter = hasWarning || hasCritical;
        else if (mapFilterStatus === 'isolir') matchesOdpFilter = hasIsolir;
      }

      // Filter based on search query
      let matchesOdpSearch = true;
      if (mapSearch) {
        const query = mapSearch.toLowerCase();
        const odpSelfMatch = odp.name.toLowerCase().includes(query) || (odp.location && odp.location.toLowerCase().includes(query));
        const odcMatch = odp.odc?.name?.toLowerCase().includes(query);
        const hasCustMatch = odp.customers?.some((cust) => 
          cust.name.toLowerCase().includes(query) || 
          (cust.pppoeUser && cust.pppoeUser.toLowerCase().includes(query))
        );
        matchesOdpSearch = Boolean(odpSelfMatch || odcMatch || hasCustMatch);
      }

      if (!matchesOdpFilter || !matchesOdpSearch) return;

      const totalCust = odp.customers?.length || 0;
      const capacity = odp.capacity || 8;
      
      let odpIconClass = 'odp-marker';
      let odpEmoji = '⚡';
      if (hasCritical) {
        odpIconClass = 'odp-marker-critical';
        odpEmoji = '🚨';
      } else if (hasWarning) {
        odpIconClass = 'odp-marker-warning';
        odpEmoji = '⚠️';
      }

      const odpIcon = createCustomIcon(odpIconClass, odp.name, odpEmoji);

      const popupContent = `
        <div class="map-popup-card">
          <h4>⚡ ${odp.name}</h4>
          <p><strong>Lokasi:</strong> ${odp.location || '-'}</p>
          <p><strong>Kapasitas Port:</strong> ${totalCust}/${capacity} Terpakai</p>
          <p><strong>Parent ODC:</strong> ${odp.odc?.name || 'Tidak ada'}</p>
          <p><strong>Status Redaman:</strong> <span class="dBm-val ${hasCritical ? 'critical' : hasWarning ? 'warning' : 'good'}">${hasCritical ? 'Kritis (<= -27 dBm)' : hasWarning ? 'Peringatan (<= -22 dBm)' : 'Baik (> -22 dBm)'}</span></p>
          ${odp.notes ? `<p class="notes">"${odp.notes}"</p>` : ''}
        </div>
      `;

      L.marker([odp.lat, odp.lng], { icon: odpIcon })
        .addTo(map)
        .bindPopup(popupContent);

      // Draw Heatmap Overlay around ODP with critical/warning issues
      if (hasCritical) {
        L.circle([odp.lat, odp.lng], {
          color: '#ef4444',
          fillColor: '#ef4444',
          fillOpacity: 0.15,
          radius: 120,
          weight: 1,
          dashArray: '3, 6'
        }).addTo(map);
      } else if (hasWarning) {
        L.circle([odp.lat, odp.lng], {
          color: '#f59e0b',
          fillColor: '#f59e0b',
          fillOpacity: 0.1,
          radius: 100,
          weight: 1,
          dashArray: '3, 6'
        }).addTo(map);
      }

      // Draw fiber link ODC -> ODP
      if (odp.odcId) {
        const parentOdc = odcs.find(o => o.id === odp.odcId);
        if (parentOdc && parentOdc.lat && parentOdc.lng) {
          // Draw elegant glowing polyline
          const pathPoints: LatLngTuple[] = [
            [parentOdc.lat, parentOdc.lng],
            odpPos
          ];
          
          L.polyline(pathPoints, {
            color: hasCritical ? '#ef4444' : hasWarning ? '#f59e0b' : 'hsl(190, 90%, 55%)',
            weight: 3,
            opacity: 0.8,
            dashArray: '5, 10',
            lineJoin: 'round'
          }).addTo(map);
        }
      }

      // 3. Draw connected customers and ODP -> Customer drop cables
      odp.customers?.forEach((cust) => {
        if (!cust.lat || !cust.lng) return;

        const isIsolir = cust.status === 'isolir';
        const isNonaktif = cust.status === 'nonaktif';
        const att = cust.attenuation ? Number(cust.attenuation) : 0;
        const isCritical = att <= -27;
        const isWarning = att <= -22 && att > -27;

        // Customer search/filter matching
        let matchesCustFilter = true;
        if (mapFilterStatus !== 'all') {
          if (mapFilterStatus === 'critical') matchesCustFilter = isCritical;
          else if (mapFilterStatus === 'warning') matchesCustFilter = isWarning || isCritical;
          else if (mapFilterStatus === 'isolir') matchesCustFilter = isIsolir;
        }

        let matchesCustSearch = true;
        if (mapSearch) {
          const query = mapSearch.toLowerCase();
          matchesCustSearch = cust.name.toLowerCase().includes(query) ||
                              !!cust.pppoeUser?.toLowerCase().includes(query) ||
                              !!cust.address?.toLowerCase().includes(query);
        }

        if (!matchesCustFilter || !matchesCustSearch) return;

        let markerClass = 'cust-marker-active';
        let emoji = '🏠';
        if (isCritical) {
          markerClass = 'cust-marker-critical';
          emoji = '🚨';
          
          // Draw a small red heatmap overlay circle around the critical customer
          L.circle([cust.lat, cust.lng], {
            color: '#ef4444',
            fillColor: '#ef4444',
            fillOpacity: 0.25,
            radius: 50,
            weight: 1,
            dashArray: '2, 4'
          }).addTo(map);
        } else if (isWarning) {
          markerClass = 'cust-marker-warning';
          emoji = '⚠️';

          // Draw warning circle
          L.circle([cust.lat, cust.lng], {
            color: '#f59e0b',
            fillColor: '#f59e0b',
            fillOpacity: 0.15,
            radius: 40,
            weight: 1,
            dashArray: '2, 4'
          }).addTo(map);
        } else if (isIsolir) {
          markerClass = 'cust-marker-isolir';
          emoji = '🔒';
        } else if (isNonaktif) {
          markerClass = 'cust-marker-nonactive';
          emoji = '⚪';
        }

        const custIcon = createCustomIcon(markerClass, cust.name, emoji);

        const custPopup = `
          <div class="map-popup-card">
            <h4>👤 ${cust.name}</h4>
            <p><strong>Status:</strong> <span class="status-badge ${cust.status}">${cust.status}</span></p>
            <p><strong>PPPoE User:</strong> ${cust.pppoeUser || '-'}</p>
            <p><strong>Paket:</strong> ${cust.package?.name || '-'}</p>
            <p><strong>Koneksi:</strong> ${odp.name} - Port ${cust.odpPort || '-'}</p>
            <p><strong>Redaman:</strong> <span class="dBm-val ${isCritical ? 'critical' : isWarning ? 'warning' : 'good'}">${cust.attenuation ? `${cust.attenuation} dBm` : '-'}</span></p>
            <p><strong>Alamat:</strong> ${cust.address || '-'}</p>
          </div>
        `;

        L.marker([cust.lat, cust.lng], { icon: custIcon })
          .addTo(map)
          .bindPopup(custPopup);

        // Draw drop cable line ODP -> Customer
        const dropCable: LatLngTuple[] = [
          odpPos,
          [cust.lat, cust.lng]
        ];

        L.polyline(dropCable, {
          color: isIsolir ? 'hsl(355, 85%, 55%)' : isCritical ? '#ef4444' : isWarning ? '#f59e0b' : 'hsl(145, 80%, 45%)',
          weight: 1.5,
          opacity: 0.6,
          lineJoin: 'round'
        }).addTo(map);
      });
    });
  };
  // Trigger Leaflet map draw when active tab is map & leaflet is loaded
  const drawMap = useEffectEvent(() => initMap());
  useEffect(() => {
    if (activeTab === 'map' && isLeafletReady && odcs.length > 0) {
      // Small timeout to allow container rendering
      const timer = setTimeout(drawMap, 300);
      return () => clearTimeout(timer);
    }
  }, [activeTab, isLeafletReady, odcs, odps, mapSearch, mapFilterStatus]);



  // Node tree collapsibility
  const toggleNode = (id: string) => {
    setCollapsedNodes(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Helper: check if a tree node is collapsed
  const isCollapsed = (id: string) => !!collapsedNodes[id];

  // Helper: check if a node matches query or has a child matching query
  const matchesSearch = (node: TopologyNode): boolean => {
    if (!treeSearch) return true;
    const query = treeSearch.toLowerCase();
    
    // Check self
    if (node.name.toLowerCase().includes(query) || (node.pppoeUser && node.pppoeUser.toLowerCase().includes(query))) {
      return true;
    }
    
    // Check children recursively
    if (node.children && node.children.length > 0) {
      return node.children.some((child) => matchesSearch(child));
    }
    
    return false;
  };

  // CRUD actions: ODC
  const handleOdcSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const isEdit = odcModalMode === 'edit';
      const res = await apiFetch('/api/network/odc', {
        method: 'POST',
        body: JSON.stringify({
          action: isEdit ? 'update' : 'create',
          id: odcForm.id,
          name: odcForm.name,
          location: odcForm.location,
          lat: odcForm.lat ? parseFloat(odcForm.lat) : undefined,
          lng: odcForm.lng ? parseFloat(odcForm.lng) : undefined,
          capacity: odcForm.capacity ? parseInt(odcForm.capacity) : 48,
          notes: odcForm.notes,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setSuccess(isEdit ? 'ODC berhasil diperbarui' : 'ODC baru berhasil dibuat');
        setShowOdcModal(false);
        setOdcForm({ id: '', name: '', location: '', lat: '', lng: '', capacity: '48', notes: '' });
        reloadData();
        setTimeout(() => setSuccess(null), 3000);
      } else {
        setError(data.error || 'Terjadi kesalahan saat menyimpan ODC.');
      }
    } catch (err) {
      setError(errorMessage(err) || 'Terjadi kesalahan sistem.');
    }
  };

  const handleEditOdc = (odc: Odc) => {
    setOdcForm({
      id: odc.id,
      name: odc.name,
      location: odc.location || '',
      lat: odc.lat?.toString() || '',
      lng: odc.lng?.toString() || '',
      capacity: odc.capacity?.toString() || '48',
      notes: odc.notes || '',
    });
    setOdcModalMode('edit');
    setShowOdcModal(true);
  };

  const handleDeleteOdc = async (id: string, name: string) => {
    if (!confirm(`Apakah Anda yakin ingin menghapus ODC "${name}"? Menghapus ODC juga dapat memutus link ODP yang terhubung.`)) return;
    try {
      const res = await apiFetch('/api/network/odc', {
        method: 'POST',
        body: JSON.stringify({ action: 'delete', id }),
      });
      const data = await res.json();
      if (data.success) {
        setSuccess(`ODC "${name}" berhasil dihapus.`);
        reloadData();
        setTimeout(() => setSuccess(null), 3000);
      } else {
        setError(data.error || 'Gagal menghapus ODC.');
      }
    } catch (err) {
      setError(errorMessage(err) || 'Terjadi kesalahan sistem.');
    }
  };

  // CRUD actions: ODP
  const handleOdpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const isEdit = odpModalMode === 'edit';
      const res = await apiFetch('/api/network/odp', {
        method: 'POST',
        body: JSON.stringify({
          action: isEdit ? 'update' : 'create',
          id: odpForm.id,
          odcId: odpForm.odcId || null,
          name: odpForm.name,
          location: odpForm.location,
          lat: odpForm.lat ? parseFloat(odpForm.lat) : undefined,
          lng: odpForm.lng ? parseFloat(odpForm.lng) : undefined,
          capacity: odpForm.capacity ? parseInt(odpForm.capacity) : 8,
          notes: odpForm.notes,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setSuccess(isEdit ? 'ODP berhasil diperbarui' : 'ODP baru berhasil dibuat');
        setShowOdpModal(false);
        setOdpForm({ id: '', name: '', odcId: '', location: '', lat: '', lng: '', capacity: '8', notes: '' });
        reloadData();
        setTimeout(() => setSuccess(null), 3000);
      } else {
        setError(data.error || 'Terjadi kesalahan saat menyimpan ODP.');
      }
    } catch (err) {
      setError(errorMessage(err) || 'Terjadi kesalahan sistem.');
    }
  };

  const handleEditOdp = (odp: Odp) => {
    setOdpForm({
      id: odp.id,
      name: odp.name,
      odcId: odp.odcId || '',
      location: odp.location || '',
      lat: odp.lat?.toString() || '',
      lng: odp.lng?.toString() || '',
      capacity: odp.capacity?.toString() || '8',
      notes: odp.notes || '',
    });
    setOdpModalMode('edit');
    setShowOdpModal(true);
  };

  const handleDeleteOdp = async (id: string, name: string) => {
    if (!confirm(`Apakah Anda yakin ingin menghapus ODP "${name}"? Pelanggan yang terhubung akan diputus port-nya.`)) return;
    try {
      const res = await apiFetch('/api/network/odp', {
        method: 'POST',
        body: JSON.stringify({ action: 'delete', id }),
      });
      const data = await res.json();
      if (data.success) {
        setSuccess(`ODP "${name}" berhasil dihapus.`);
        reloadData();
        setTimeout(() => setSuccess(null), 3000);
      } else {
        setError(data.error || 'Gagal menghapus ODP.');
      }
    } catch (err) {
      setError(errorMessage(err) || 'Terjadi kesalahan sistem.');
    }
  };

  // Port assign/update customer & attenuation
  const handleOpenPortAction = (portNum: number, currentCustId?: string, currentAtt?: number) => {
    if (!selectedOdpForPorts) return;
    setPortActionModal({
      odpId: selectedOdpForPorts.id,
      portNumber: portNum,
      currentCustomerId: currentCustId,
      currentAttenuation: currentAtt
    });
    setSelectedCustomerForPort(currentCustId || '');
    setAttenuationInput(currentAtt ? currentAtt.toString() : '-19.0');
  };

  const handleSavePort = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!portActionModal) return;

    try {
      setLoading(true);
      
      // Update customer in backend directly using an API call to customers route or custom endpoint
      // We will make a POST to /api/customers to assign ODP & port details.
      const res = await apiFetch(`/api/customers`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'assign_port',
          odpId: selectedCustomerForPort ? portActionModal.odpId : null,
          odpPort: selectedCustomerForPort ? portActionModal.portNumber : null,
          attenuation: selectedCustomerForPort ? parseFloat(attenuationInput) : null,
          customerId: selectedCustomerForPort || portActionModal.currentCustomerId, // If empty, we are unassigning the current customer
        })
      });

      const data = await res.json();
      if (data.success) {
        setSuccess('Koneksi Port ODP berhasil diperbarui');
        setPortActionModal(null);
        setSelectedCustomerForPort('');
        
        // Refresh local data state & rebuild port viewer
        await reloadData();
        
        // Find updated ODP for rendering ports list
        const updatedOdp = odps.find(o => o.id === portActionModal.odpId);
        if (updatedOdp) {
          // Trigger ODP UI refresh
          const latestRes = await apiFetch('/api/network/odp');
          const latestData = await latestRes.json();
          if (latestData.success) {
            const reloadedOdp = (latestData.odps as Odp[]).find((o) => o.id === portActionModal.odpId);
            setSelectedOdpForPorts(reloadedOdp ?? null);
          }
        }
        
        setTimeout(() => setSuccess(null), 3000);
      } else {
        setError(data.error || 'Gagal mengubah setting Port.');
      }
    } catch (err) {
      setError(errorMessage(err) || 'Terjadi kesalahan sistem.');
    } finally {
      setLoading(false);
    }
  };

  // Helper: compute coordinates and lines for SVG network topology visualization
  const buildSvgLayout = () => {
    if (!topologyTree) return { nodes: [], lines: [], width: 880, height: 400 };

    const nodes: LayoutNode[] = [];
    const lines: LayoutLine[] = [];

    // 1. Compute heights of all visible nodes recursively
    const computeHeights = (node: TopologyNode): number => {
      if (!node) return 0;
      
      const isVisible = matchesSearch(node);
      if (!isVisible) return 0;

      const collapsed = !!collapsedNodes[node.id];
      const hasChildren = !!node.children?.length;

      if (collapsed || !hasChildren) {
        node.totalHeight = 60; // 60px slot per visible leaf/collapsed node
        return 60;
      }

      let childrenHeight = 0;
      node.children!.forEach((child) => {
        childrenHeight += computeHeights(child);
      });

      node.totalHeight = Math.max(60, childrenHeight);
      return node.totalHeight;
    };

    const totalHeight = computeHeights(topologyTree);
    const svgHeight = Math.max(500, totalHeight + 40);
    const svgWidth = 880; // Fixed horizontal spacing: NOC (60), ODC (280), ODP (500), Customer (720)

    // 2. Assign coordinates recursively
    const assignPositions = (node: TopologyNode, x: number, yStart: number, parentNode?: TopologyNode) => {
      if (!node) return;
      
      const isVisible = matchesSearch(node);
      if (!isVisible) return;

      const collapsed = !!collapsedNodes[node.id];
      const hasChildren = !!node.children?.length;

      node.x = x;
      if (collapsed || !hasChildren) {
        node.y = yStart + 30; // Center of the 60px height slot
      } else {
        node.y = yStart + (node.totalHeight ?? 0) / 2;
      }

      // Add to nodes list
      nodes.push({
        id: node.id,
        name: node.name,
        type: node.type,
        status: node.status,
        port: node.port,
        attenuation: node.attenuation,
        pppoeUser: node.pppoeUser,
        packageName: node.packageName,
        location: node.location,
        capacity: node.capacity,
        x: node.x ?? 0,
        y: node.y ?? 0,
        collapsed,
        hasChildren,
        rawNode: node
      });

      // Add line from parent to this node
      if (parentNode) {
        let strokeColor = 'rgba(74, 222, 128, 0.4)'; // Active green
        let isGlow = false;
        let strokeDasharray = undefined;

        if (node.type === 'customer') {
          if (node.status === 'isolir') {
            strokeColor = 'rgba(245, 158, 11, 0.6)'; // Warning amber
            strokeDasharray = '4 4';
          } else if (node.status === 'nonaktif') {
            strokeColor = 'rgba(156, 163, 175, 0.4)'; // Gray offline
          } else if (node.attenuation && Number(node.attenuation) < -25) {
            strokeColor = 'rgba(239, 68, 68, 0.7)'; // Critical red
            isGlow = true;
          } else if (node.attenuation && Number(node.attenuation) < -22) {
            strokeColor = 'rgba(245, 158, 11, 0.6)'; // Warning amber
          }
        } else {
          // Backbone links: NOC -> ODC and ODC -> ODP
          strokeColor = 'rgba(139, 92, 246, 0.5)'; // Purple backbone line
        }

        lines.push({
          id: `line-${parentNode.id}-${node.id}`,
          x1: parentNode.x ?? 0,
          y1: parentNode.y ?? 0,
          x2: node.x,
          y2: node.y,
          strokeColor,
          isGlow,
          strokeDasharray
        });
      }

      // Process children if not collapsed
      if (!collapsed && hasChildren) {
        let currentY = yStart;
        node.children!.forEach((child) => {
          const childHeight = child.totalHeight || 0;
          if (childHeight > 0) {
            assignPositions(child, x + 220, currentY, node);
            currentY += childHeight;
          }
        });
      }
    };

    assignPositions(topologyTree, 80, 20);

    return { nodes, lines, width: svgWidth, height: svgHeight };
  };

  // Node tree rendering function
  const renderTreeNode = (node: TopologyNode, level = 0): React.ReactNode => {
    if (!matchesSearch(node)) return null;

    const isCollapsible = node.type !== 'customer';
    const collapsed = isCollapsed(node.id);
    const hasChildren = !!node.children?.length;

    // Visual themes for different node types
    let cardClass = 'tree-node-noc';
    let icon = '📡';
    let badge = null;

    if (node.type === 'odc') {
      cardClass = 'tree-node-odc';
      icon = '🏢';
      badge = `${node.children?.length || 0} ODP`;
    } else if (node.type === 'odp') {
      cardClass = 'tree-node-odp';
      icon = '⚡';
      const occupiedPorts = node.children?.length || 0;
      badge = `${occupiedPorts}/${node.capacity || 8} Port`;
    } else if (node.type === 'customer') {
      cardClass = `tree-node-cust ${node.status}`;
      icon = node.status === 'isolir' ? '🔒' : node.status === 'nonaktif' ? '⚪' : '🏠';
    }

    return (
      <div key={node.id} className="tree-node-wrapper" style={{ marginLeft: `${level * 24}px` }}>
        <div className={`tree-node-item ${cardClass} flex items-center justify-between`}>
          <div className="flex items-center gap-3 flex-1 min-w-0" onClick={() => isCollapsible && toggleNode(node.id)}>
            <div className="tree-node-indicator flex items-center justify-center">
              {isCollapsible && hasChildren ? (
                collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />
              ) : null}
            </div>
            <span className="tree-node-icon">{icon}</span>
            <div className="tree-node-content min-w-0">
              <span className="node-title font-semibold block text-[12px] truncate">{node.name}</span>
              {node.location && <span className="node-subtitle text-[11px] text-subtle block truncate">{node.location}</span>}
              {node.type === 'customer' && (
                <span className="node-subtitle text-[11px] text-subtle block truncate">
                  Port {node.port} • {node.packageName || 'Tanpa Paket'} • <span className={`dBm-tag ${Number(node.attenuation) < -25 ? 'critical' : Number(node.attenuation) < -22 ? 'warning' : 'good'}`}>{node.attenuation ? `${node.attenuation} dBm` : '-'}</span>
                </span>
              )}
            </div>
          </div>
          {badge && <span className="tree-node-badge text-[11px] px-2 py-0.5 rounded-full font-bold">{badge}</span>}
          {node.type === 'odp' && (
            <button
              className="btn btn-ghost btn-xs text-muted-foreground flex items-center gap-1 px-2 ml-2"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedOdpForPorts(odps.find((o) => o.id === node.id) ?? null);
                setActiveTab('manager');
              }}
            >
              <Sliders size={12} /> Port
            </button>
          )}
        </div>
        
        {hasChildren && !collapsed && (
          <div className="tree-children-connector-line">
            {node.children?.map((child) => renderTreeNode(child, level + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="tw">
      <div className="network-dashboard-container">
        {/* Alert Notifications */}
        {error && (
          <div className="alert alert-danger flex items-center gap-3 mb-5 animate-fade-in">
            <AlertTriangle size={20} />
            <span>{error}</span>
            <button className="btn btn-ghost btn-sm ml-auto" onClick={() => setError(null)}><X size={16} /></button>
          </div>
        )}

        {success && (
          <div className="alert alert-success flex items-center gap-3 mb-5 animate-fade-in">
            <CheckCircle size={20} />
            <span>{success}</span>
            <button className="btn btn-ghost btn-sm ml-auto" onClick={() => setSuccess(null)}><X size={16} /></button>
          </div>
        )}

        {/* Network Stats Cards */}
        <div className="kpi-grid">
          <div className="kpi-card card">
            <div className="kpi-icon" style={{ background: 'var(--purple-bg)', color: 'var(--purple)' }}><Server size={24} /></div>
            <div>
              <span className="text-subtle text-[11px] uppercase font-bold tracking-wider">Total ODC</span>
              <h3 className="text-[24px] font-black mt-1">{odcs.length}</h3>
              <span className="text-[11px] text-subtle block mt-1">Kabin Pusat Distribusi</span>
            </div>
          </div>

          <div className="kpi-card card">
            <div className="kpi-icon" style={{ background: 'var(--info-bg)', color: 'var(--info)' }}><Network size={24} /></div>
            <div>
              <span className="text-subtle text-[11px] uppercase font-bold tracking-wider">Total ODP</span>
              <h3 className="text-[24px] font-black mt-1">{odps.length}</h3>
              <span className="text-[11px] text-subtle block mt-1">Splicing / Splitter Box</span>
            </div>
          </div>

          <div className="kpi-card card">
            <div className="kpi-icon" style={{ background: 'var(--success-bg)', color: 'var(--success)' }}><Activity size={24} /></div>
            <div>
              <span className="text-subtle text-[11px] uppercase font-bold tracking-wider">Port Terpakai</span>
              <h3 className="text-[24px] font-black mt-1">
                {odps.reduce((acc, o) => acc + (o.customers?.length || 0), 0)} / {odps.reduce((acc, o) => acc + (o.capacity || 8), 0)}
              </h3>
              <span className="text-[11px] text-success block mt-1 font-semibold">
                {Math.round((odps.reduce((acc, o) => acc + (o.customers?.length || 0), 0) / (odps.reduce((acc, o) => acc + (o.capacity || 8), 0) || 1)) * 100)}% Efisiensi Port
              </span>
            </div>
          </div>

          <div className="kpi-card card">
            <div className="kpi-icon" style={{ background: 'var(--warning-bg)', color: 'var(--warning)' }}><AlertTriangle size={24} /></div>
            <div>
              <span className="text-subtle text-[11px] uppercase font-bold tracking-wider">Redaman Buruk</span>
              <h3 className="text-[24px] font-black mt-1 text-warning">
                {odps.reduce((acc, o) => acc + (o.customers?.filter((c) => Number(c.attenuation) < -24.0).length || 0), 0)}
              </h3>
              <span className="text-[11px] text-subtle block mt-1">Di bawah -24.0 dBm (RFT)</span>
            </div>
          </div>
        </div>

        {/* Tabs Layout */}
        <div className="card tab-card mb-6">
          <div className="tab-header flex flex-wrap sm:flex-nowrap justify-between items-start gap-3">
            <div className="tabs flex-1 min-w-0">
              <button
                className={`tab-btn flex items-center gap-1.5 ${activeTab === 'map' ? 'active' : ''}`}
                onClick={() => setActiveTab('map')}
              >
                <Map size={16} /> Peta Jaringan & ODP
              </button>
              <button
                className={`tab-btn flex items-center gap-1.5 ${activeTab === 'tree' ? 'active' : ''}`}
                onClick={() => setActiveTab('tree')}
              >
                <Network size={16} /> Topologi Pohon
              </button>
              <button
                className={`tab-btn flex items-center gap-1.5 ${activeTab === 'manager' ? 'active' : ''}`}
                onClick={() => setActiveTab('manager')}
              >
                <Sliders size={16} /> Kelola Hardware & Port
              </button>
              <button
                className={`tab-btn flex items-center gap-1.5 ${activeTab === 'noc' ? 'active' : ''}`}
                onClick={() => setActiveTab('noc')}
              >
                <Activity size={16} /> Dashboard NOC & SLA Router
              </button>
              <button
                className={`tab-btn flex items-center gap-1.5 ${activeTab === 'ipam' ? 'active' : ''}`}
                onClick={() => setActiveTab('ipam')}
              >
                <Database size={16} /> IPAM & DHCP Pool
              </button>
            </div>

            <button className="btn btn-ghost btn-sm flex items-center gap-1.5" onClick={fetchData} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Segarkan
            </button>
          </div>

          {/* Tab content 1: Leaflet map */}
          {activeTab === 'map' && (
            <div className="map-tab-content">
              <div className="map-info-banner flex justify-between items-center bg-dark p-3 rounded-[var(--radius-md)] mb-4 border">
                <span className="text-[12px] text-subtle flex items-center gap-2">
                  <MapPin size={16} className="text-info" /> Peta interaktif menggambarkan letak ODC (Kabin) dan ODP (Splitter). Garis menunjukkan tarikan kabel optik feeder.
                </span>
                <div className="map-legend flex gap-3 text-[11px] font-semibold">
                  <span className="flex items-center gap-1"><span className="legend-dot odc">🏢</span> ODC Site</span>
                  <span className="flex items-center gap-1"><span className="legend-dot odp">⚡</span> ODP Box</span>
                  <span className="flex items-center gap-1"><span className="legend-dot active">🏠</span> Aktif</span>
                  <span className="flex items-center gap-1"><span className="legend-dot isolir">🔒</span> Isolir</span>
                </div>
              </div>

              {/* Map Search & Heatmap Overlay Filters */}
              <div className="map-controls-grid grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
                {/* Search input */}
                <div className="search-box relative flex items-center">
                  <input
                    type="text"
                    placeholder="Cari ODP, Pelanggan, atau PPPoE..."
                    value={mapSearch}
                    onChange={(e) => setMapSearch(e.target.value)}
                    className="form-control pl-9 w-full text-[12px] py-2"
                    style={{ paddingLeft: '36px' }}
                  />
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
                  {mapSearch && (
                    <button 
                      onClick={() => setMapSearch('')} 
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-subtle hover:text-foreground"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {/* Status filter dropdown */}
                <div className="filter-box flex items-center gap-2">
                  <span className="text-[11px] text-subtle whitespace-nowrap font-semibold">Filter Redaman:</span>
                  <select
                    value={mapFilterStatus}
                    onChange={(e) => setMapFilterStatus(e.target.value as typeof mapFilterStatus)}
                    className="form-control text-[12px] py-2 px-3"
                  >
                    <option value="all">Semua ODP & Pelanggan</option>
                    <option value="critical">🔴 Sinyal Kritis (≤ -27 dBm)</option>
                    <option value="warning">🟡 Peringatan (≤ -22 dBm)</option>
                    <option value="isolir">🔒 Terisolir (Nonaktif/Isolir)</option>
                  </select>
                </div>

                {/* Stats summary */}
                <div className="flex justify-end items-center gap-3 text-[11px]">
                  <div className="stats-badge px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-dark border border-danger text-danger font-bold flex items-center gap-1" style={{ borderColor: 'rgba(239, 68, 68, 0.3)' }}>
                    <span className="w-2 h-2 rounded-full bg-danger animate-pulse"></span>
                    Kritis: {
                      odps.reduce((acc, odp) => {
                        const hasCrit = odp.customers?.some((c) => (c.attenuation ? Number(c.attenuation) : 0) <= -27);
                        return acc + (hasCrit ? 1 : 0);
                      }, 0)
                    } ODP
                  </div>
                  <div className="stats-badge px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-dark border border-warning text-warning font-bold flex items-center gap-1" style={{ borderColor: 'rgba(245, 158, 11, 0.3)' }}>
                    <span className="w-2 h-2 rounded-full bg-warning animate-pulse"></span>
                    Warning: {
                      odps.reduce((acc, odp) => {
                        const hasWarn = odp.customers?.some((c) => {
                          const att = c.attenuation ? Number(c.attenuation) : 0;
                          return att <= -22 && att > -27;
                        });
                        return acc + (hasWarn ? 1 : 0);
                      }, 0)
                    } ODP
                  </div>
                </div>
              </div>

              <div className="leaflet-map-wrapper rounded-[var(--radius-md)] overflow-hidden border" style={{ height: '550px', background: '#111827' }}>
                <div ref={mapContainerRef} style={{ width: '100%', height: '100%' }}>
                  {!isLeafletReady && (
                    <div className="flex flex-col items-center justify-center h-full text-subtle">
                      <RefreshCw className="animate-spin mb-3" size={32} />
                      <span>Memuat Peta Leaflet.js...</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Tab content 2: Interactive Tree */}
          {activeTab === 'tree' && (
            <div className="tree-tab-content">
              <div className="flex justify-between items-center gap-4 mb-5 flex-wrap">
                <div className="flex-1 min-w-[220px] relative">
                  <Search size={18} className="absolute left-3 top-2.5 text-subtle" />
                  <input
                    type="text"
                    placeholder="Cari ODC, ODP, atau pelanggan PPPoE dalam topologi..."
                    value={treeSearch}
                    onChange={(e) => setTreeSearch(e.target.value)}
                    className="form-control pl-10 w-full"
                  />
                </div>
                <div className="flex-wrap flex items-center gap-3">
                  {/* Toggle View Mode */}
                  <div className="btn-group border rounded-[var(--radius-md)] p-0.5 bg-dark flex gap-1">
                    <button
                      className={`btn btn-xs flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-sm)] ${treeViewMode === 'svg' ? 'btn-primary' : 'btn-ghost text-subtle'}`}
                      onClick={() => setTreeViewMode('svg')}
                    >
                      <Eye size={12} /> Visual Grafis (SVG)
                    </button>
                    <button
                      className={`btn btn-xs flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-sm)] ${treeViewMode === 'list' ? 'btn-primary' : 'btn-ghost text-subtle'}`}
                      onClick={() => setTreeViewMode('list')}
                    >
                      <List size={12} /> Tampilan Daftar
                    </button>
                  </div>
                  <button
                    className="btn btn-ghost btn-sm flex items-center gap-1.5"
                    onClick={() => {
                      setCollapsedNodes({});
                      setTreeSearch('');
                    }}
                  >
                    Expand Semua
                  </button>
                </div>
              </div>

              {treeViewMode === 'list' ? (
                <div className="topology-tree-container rounded-[var(--radius-md)] p-5 border overflow-y-auto" style={{ maxHeight: '600px', background: 'rgba(15, 23, 42, 0.4)' }}>
                  {topologyTree ? (
                    renderTreeNode(topologyTree)
                  ) : (
                    <div className="text-center text-subtle p-10">Topologi kosong. Pastikan Anda telah mengonfigurasi ODC/ODP.</div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col lg:flex-row gap-5 items-stretch">
                  {/* SVG Canvas Column */}
                  <div className="flex-1 flex flex-col">
                    {/* Zoom controls banner */}
                    <div className="flex flex-wrap gap-2 justify-between items-center bg-darker p-2 rounded-t-[var(--radius-md)] border border-b-0 text-[11px] text-subtle">
                      <span className="flex items-center gap-1.5 font-medium pl-2">
                        <Info size={14} className="text-info" /> Double-click node ODC/ODP untuk toggle collapse. Klik untuk melihat detail node.
                      </span>
                      <div className="flex items-center gap-2 pr-2">
                        <button className="btn btn-ghost btn-xs flex items-center gap-1 px-1.5 rounded-[var(--radius-sm)]" onClick={() => setZoomScale(Math.max(0.5, zoomScale - 0.15))}>
                          <ZoomOut size={12} /> Zoom Out
                        </button>
                        <span className="font-bold w-9 text-center">{Math.round(zoomScale * 100)}%</span>
                        <button className="btn btn-ghost btn-xs flex items-center gap-1 px-1.5 rounded-[var(--radius-sm)]" onClick={() => setZoomScale(Math.min(1.5, zoomScale + 0.15))}>
                          <ZoomIn size={12} /> Zoom In
                        </button>
                        <button className="btn btn-ghost btn-xs flex items-center gap-1 px-1.5 rounded-[var(--radius-sm)]" onClick={() => setZoomScale(1.0)}>
                          <Maximize2 size={12} /> Reset
                        </button>
                      </div>
                    </div>
                    {/* SVG Viewport */}
                    <div className="topology-svg-wrapper border rounded-b-[var(--radius-md)] overflow-auto" style={{ height: '580px', position: 'relative' }}>
                      {topologyTree ? (
                        (() => {
                          const layout = buildSvgLayout();
                          return (
                            <svg
                              width={layout.width * zoomScale}
                              height={layout.height * zoomScale}
                              style={{ minWidth: '100%', minHeight: '100%', display: 'block', background: '#020617' }}
                              className="topology-svg-element"
                            >
                              <g transform={`scale(${zoomScale})`}>
                                {/* Grid pattern background */}
                                <defs>
                                  <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                                    <path d="M 40 0 L 0 0 0 40" fill="none" className="topology-svg-grid" />
                                  </pattern>
                                </defs>
                                <rect width="100%" height="100%" fill="url(#grid)" />

                                {/* 1. Connection lines */}
                                {layout.lines.map((line) => (
                                  <g key={line.id}>
                                    {line.isGlow && (
                                      <path
                                        d={`M ${line.x1} ${line.y1} C ${(line.x1 + line.x2) / 2} ${line.y1}, ${(line.x1 + line.x2) / 2} ${line.y2}, ${line.x2} ${line.y2}`}
                                        stroke={line.strokeColor}
                                        strokeWidth="5"
                                        fill="none"
                                        opacity="0.3"
                                        filter="blur(3px)"
                                      />
                                    )}
                                    <path
                                      d={`M ${line.x1} ${line.y1} C ${(line.x1 + line.x2) / 2} ${line.y1}, ${(line.x1 + line.x2) / 2} ${line.y2}, ${line.x2} ${line.y2}`}
                                      className={`topology-svg-link ${line.isGlow ? 'glow' : ''}`}
                                      stroke={line.strokeColor}
                                      strokeWidth="1.5"
                                      strokeDasharray={line.strokeDasharray}
                                      fill="none"
                                    />
                                  </g>
                                ))}

                                {/* 2. Nodes */}
                                {layout.nodes.map((node) => {
                                  const isSelected = selectedTopologyNode?.id === node.id;
                                  
                                  let nodeColorClass = 'node-noc-circle';
                                  let radius = 18;
                                  let iconLabel = '📡';

                                  if (node.type === 'odc') {
                                    nodeColorClass = 'node-odc-circle';
                                    radius = 16;
                                    iconLabel = '🏢';
                                  } else if (node.type === 'odp') {
                                    nodeColorClass = 'node-odp-circle';
                                    radius = 14;
                                    iconLabel = '⚡';
                                  } else if (node.type === 'customer') {
                                    nodeColorClass = `node-cust-circle ${node.status}`;
                                    radius = 10;
                                    iconLabel = node.status === 'isolir' ? '🔒' : node.status === 'nonaktif' ? '⚪' : '🏠';
                                  }

                                  return (
                                    <g
                                      key={node.id}
                                      transform={`translate(${node.x}, ${node.y})`}
                                      className={`topology-svg-node ${isSelected ? 'selected' : ''}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedTopologyNode(node);
                                      }}
                                      onDoubleClick={(e) => {
                                        e.stopPropagation();
                                        if (node.type !== 'customer') {
                                          toggleNode(node.id);
                                        }
                                      }}
                                    >
                                      {node.type === 'customer' && node.status === 'isolir' && (
                                        <circle r={radius + 8} fill="none" stroke="rgba(239, 68, 68, 0.4)" strokeWidth="1.5" className="animate-pulse" />
                                      )}
                                      
                                      <circle
                                        r={radius}
                                        className={`topology-svg-node-circle ${nodeColorClass}`}
                                      />
                                      
                                      <text y="4" className="text-[11px]" textAnchor="middle" style={{ pointerEvents: 'none', fontSize: radius > 12 ? '12px' : '9px' }}>
                                        {iconLabel}
                                      </text>

                                      <text
                                        y={node.type === 'customer' ? -16 : -22}
                                        className="topology-svg-text"
                                      >
                                        {node.name}
                                      </text>

                                      {node.type === 'customer' && node.attenuation && (
                                        <text
                                          y="22"
                                          className="topology-svg-subtext"
                                        >
                                          {node.attenuation} dBm
                                        </text>
                                      )}

                                      {node.type === 'odp' && (
                                        <text
                                          y="24"
                                          className="topology-svg-subtext"
                                        >
                                          {node.rawNode.children?.length || 0}/{node.capacity || 8} P
                                        </text>
                                      )}

                                      {node.type === 'odc' && (
                                        <text
                                          y="26"
                                          className="topology-svg-subtext"
                                        >
                                          {node.rawNode.children?.length || 0} ODP
                                        </text>
                                      )}

                                      {node.hasChildren && (
                                        <g transform={`translate(${radius + 2}, ${-radius + 2})`} onClick={(e) => { e.stopPropagation(); toggleNode(node.id); }}>
                                          <circle r="6" fill="#1e293b" stroke="var(--glass-border)" strokeWidth="1" />
                                          <text y="2" style={{ fontSize: '7px', fill: '#94a3b8', fontStyle: 'bold' }} textAnchor="middle">
                                            {node.collapsed ? '+' : '-'}
                                          </text>
                                        </g>
                                      )}
                                    </g>
                                  );
                                })}
                              </g>
                            </svg>
                          );
                        })()
                      ) : (
                        <div className="text-center text-subtle p-10">Topologi kosong. Pastikan Anda telah mengonfigurasi ODC/ODP.</div>
                      )}
                    </div>
                  </div>

                  {/* Sidebar Detail Panel Column */}
                  {selectedTopologyNode && (
                    <div className="topology-side-panel card p-5 flex flex-col justify-between border animate-fade-in" style={{ minHeight: '500px' }}>
                      <div>
                        <div className="flex justify-between items-center mb-4 border-b pb-3">
                          <h4 className="font-bold text-[13px] flex items-center gap-2 text-primary">
                            <Info size={16} /> Informasi Node
                          </h4>
                          <button className="btn btn-ghost btn-xs btn-icon text-subtle" onClick={() => setSelectedTopologyNode(null)}>
                            <X size={16} />
                          </button>
                        </div>

                        <div className="space-y-4">
                          <div className="bg-darker p-3 rounded-[var(--radius-md)] border text-center">
                            <span className="text-3xl block mb-1.5">
                              {selectedTopologyNode.type === 'noc' ? '📡' : selectedTopologyNode.type === 'odc' ? '🏢' : selectedTopologyNode.type === 'odp' ? '⚡' : selectedTopologyNode.status === 'isolir' ? '🔒' : '🏠'}
                            </span>
                            <h5 className="font-bold text-base text-foreground">{selectedTopologyNode.name}</h5>
                            <span className="badge badge-secondary text-[11px] uppercase mt-1.5">{selectedTopologyNode.type}</span>
                          </div>

                          <div className="space-y-2.5 text-[11px]">
                            {selectedTopologyNode.location && (
                              <div className="flex justify-between border-b border-dashed pb-2">
                                <span className="text-subtle">Lokasi</span>
                                <span className="font-semibold text-foreground">{selectedTopologyNode.location}</span>
                              </div>
                            )}

                            {selectedTopologyNode.type === 'odc' && (
                              <>
                                <div className="flex justify-between border-b border-dashed pb-2">
                                  <span className="text-subtle">Kapasitas Core</span>
                                  <span className="font-semibold text-foreground">{selectedTopologyNode.capacity} Core</span>
                                </div>
                                <div className="flex justify-between border-b border-dashed pb-2">
                                  <span className="text-subtle">Jumlah ODP Terkoneksi</span>
                                  <span className="font-semibold text-purple">{selectedTopologyNode.rawNode.children?.length || 0} ODP</span>
                                </div>
                              </>
                            )}

                            {selectedTopologyNode.type === 'odp' && (
                              <>
                                <div className="flex justify-between border-b border-dashed pb-2">
                                  <span className="text-subtle">Kapasitas Port</span>
                                  <span className="font-semibold text-foreground">{selectedTopologyNode.capacity || 8} Port</span>
                                </div>
                                <div className="flex justify-between border-b border-dashed pb-2">
                                  <span className="text-subtle">Port Terpakai</span>
                                  <span className="font-semibold text-info">{selectedTopologyNode.rawNode.children?.length || 0} Port</span>
                                </div>
                                <div className="flex justify-between border-b border-dashed pb-2">
                                  <span className="text-subtle">Rasio Efisiensi</span>
                                  <span className="font-semibold text-success">
                                    {Math.round(((selectedTopologyNode.rawNode.children?.length || 0) / (selectedTopologyNode.capacity || 8)) * 100)}%
                                  </span>
                                </div>
                              </>
                            )}

                            {selectedTopologyNode.type === 'customer' && (
                              <>
                                <div className="flex justify-between border-b border-dashed pb-2">
                                  <span className="text-subtle">Status PPPoE</span>
                                  <span className={`font-bold uppercase ${selectedTopologyNode.status === 'aktif' ? 'text-success' : selectedTopologyNode.status === 'isolir' ? 'text-danger' : 'text-subtle'}`}>
                                    {selectedTopologyNode.status}
                                  </span>
                                </div>
                                {selectedTopologyNode.pppoeUser && (
                                  <div className="flex justify-between border-b border-dashed pb-2">
                                    <span className="text-subtle">Username PPPoE</span>
                                    <span className="font-semibold text-foreground">{selectedTopologyNode.pppoeUser}</span>
                                  </div>
                                )}
                                {selectedTopologyNode.packageName && (
                                  <div className="flex justify-between border-b border-dashed pb-2">
                                    <span className="text-subtle">Paket Langganan</span>
                                    <span className="font-semibold text-foreground">{selectedTopologyNode.packageName}</span>
                                  </div>
                                )}
                                <div className="flex justify-between border-b border-dashed pb-2">
                                  <span className="text-subtle">Port Terkoneksi</span>
                                  <span className="font-semibold text-foreground">Port {selectedTopologyNode.port || '-'}</span>
                                </div>
                                {selectedTopologyNode.attenuation && (
                                  <div className="flex justify-between border-b border-dashed pb-2">
                                    <span className="text-subtle">Redaman Fiber (ONU)</span>
                                    <span className={`font-bold px-1.5 py-0.5 rounded-[var(--radius-sm)] ${Number(selectedTopologyNode.attenuation) < -25 ? 'bg-danger/15 text-danger' : Number(selectedTopologyNode.attenuation) < -22 ? 'bg-warning/15 text-warning' : 'bg-success/15 text-success'}`}>
                                      {selectedTopologyNode.attenuation} dBm
                                    </span>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="mt-6 pt-3 border-t flex flex-col gap-2">
                        {selectedTopologyNode.type === 'odp' && (
                          <button
                            className="btn btn-primary btn-sm flex items-center justify-center gap-1.5 w-full"
                            onClick={() => {
                              setSelectedOdpForPorts(odps.find((o) => o.id === selectedTopologyNode.id) ?? null);
                              setActiveTab('manager');
                            }}
                          >
                            <Sliders size={14} /> Kelola Port ODP
                          </button>
                        )}
                        {selectedTopologyNode.type === 'customer' && (
                          <a
                            href={`/dashboard/pelanggan?search=${encodeURIComponent(selectedTopologyNode.name)}`}
                            className="btn btn-primary btn-sm flex items-center justify-center gap-1.5 w-full"
                          >
                            <UserPlus size={14} /> Lihat Profil Pelanggan
                          </a>
                        )}
                        {selectedTopologyNode.type !== 'noc' && selectedTopologyNode.type !== 'customer' && (
                          <button
                            className="btn btn-ghost btn-sm flex items-center justify-center gap-1.5 w-full"
                            onClick={() => toggleNode(selectedTopologyNode.id)}
                          >
                            {selectedTopologyNode.collapsed ? 'Expand Sub-Node' : 'Collapse Sub-Node'}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Tab content 3: ODC & ODP Manager + Port manager */}
          {activeTab === 'manager' && (
            <div className="manager-tab-content grid grid-cols-1 2xl:grid-cols-3 gap-6">
              
              {/* ODC & ODP lists */}
              <div className="2xl:col-span-2 space-y-6">
                
                {/* ODCs Section */}
                <div className="odc-manager-section card bg-darker p-4 rounded-[var(--radius-md)] border">
                  <div className="flex justify-between items-center mb-3">
                    <h4 className="font-bold text-[13px] flex items-center gap-2"><Server size={18} className="text-purple" /> ODC Sites (Kabin Core)</h4>
                    <button className="btn btn-primary btn-sm flex items-center gap-1.5" onClick={() => { setOdcModalMode('create'); setOdcForm({ id: '', name: '', location: '', lat: '', lng: '', capacity: '48', notes: '' }); setShowOdcModal(true); }}>
                      <Plus size={14} /> Tambah ODC
                    </button>
                  </div>
                  <div className="table-responsive">
                    <div className="overflow-x-auto">
                      <table className="table w-full min-w-[520px]">
                        <thead>
                          <tr>
                            <th>Nama ODC</th>
                            <th>Lokasi</th>
                            <th>Kapasitas Core</th>
                            <th>Jumlah ODP</th>
                            <th className="text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody>
                          {odcs.length > 0 ? (
                            odcs.map(odc => (
                              <tr key={odc.id}>
                                <td className="font-bold text-purple">{odc.name}</td>
                                <td>{odc.location || '-'}</td>
                                <td>{odc.capacity} Core</td>
                                <td><span className="badge badge-info">{odc._count?.odps || 0} ODP</span></td>
                                <td className="text-right flex justify-end gap-1.5">
                                  <button className="btn btn-ghost btn-xs btn-icon text-subtle" onClick={() => handleEditOdc(odc)}><Edit size={12} /></button>
                                  <button className="btn btn-ghost btn-xs btn-icon text-danger" onClick={() => handleDeleteOdc(odc.id, odc.name)}><Trash2 size={12} /></button>
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr><td colSpan={5} className="text-center text-subtle">Belum ada ODC terdaftar.</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* ODPs Section */}
                <div className="odp-manager-section card bg-darker p-4 rounded-[var(--radius-md)] border">
                  <div className="flex justify-between items-center mb-3">
                    <h4 className="font-bold text-[13px] flex items-center gap-2"><Network size={18} className="text-info" /> ODP Boxes (Splitters)</h4>
                    <button className="btn btn-primary btn-sm flex items-center gap-1.5" onClick={() => { setOdpModalMode('create'); setOdpForm({ id: '', name: '', odcId: odcs[0]?.id || '', location: '', lat: '', lng: '', capacity: '8', notes: '' }); setShowOdpModal(true); }}>
                      <Plus size={14} /> Tambah ODP
                    </button>
                  </div>
                  <div className="table-responsive">
                    <div className="overflow-x-auto">
                      <table className="table w-full min-w-[520px]">
                        <thead>
                          <tr>
                            <th>Nama ODP</th>
                            <th>ODC Terhubung</th>
                            <th>Kapasitas Port</th>
                            <th>Lokasi</th>
                            <th className="text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody>
                          {odps.length > 0 ? (
                            odps.map(odp => {
                              const totalCust = odp.customers?.length || 0;
                              return (
                                <tr key={odp.id} className={selectedOdpForPorts?.id === odp.id ? 'active-row bg-muted' : ''}>
                                  <td className="font-bold text-info">{odp.name}</td>
                                  <td>{odp.odc?.name || '-'}</td>
                                  <td>
                                    <span className="font-semibold">{totalCust} / {odp.capacity}</span>
                                    <div className="capacity-bar w-20 h-1 bg-dark rounded-[var(--radius-sm)] overflow-hidden mt-1">
                                      <div className="h-full bg-success" style={{ width: `${(totalCust / (odp.capacity || 8)) * 100}%` }}></div>
                                    </div>
                                  </td>
                                  <td className="text-[11px] max-w-37.5 truncate">{odp.location || '-'}</td>
                                  <td className="text-right flex justify-end gap-1.5">
                                    <button className="btn btn-ghost btn-xs text-muted-foreground flex items-center gap-1" onClick={() => setSelectedOdpForPorts(odp)}>
                                      <Sliders size={12} /> Kelola Port
                                    </button>
                                    <button className="btn btn-ghost btn-xs btn-icon text-subtle" onClick={() => handleEditOdp(odp)}><Edit size={12} /></button>
                                    <button className="btn btn-ghost btn-xs btn-icon text-danger" onClick={() => handleDeleteOdp(odp.id, odp.name)}><Trash2 size={12} /></button>
                                  </td>
                                </tr>
                              );
                            })
                          ) : (
                            <tr><td colSpan={5} className="text-center text-subtle">Belum ada ODP terdaftar.</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

              </div>

              {/* Side Port utilizer card */}
              <div className="2xl:col-span-1">
                <div className="port-utilizer-card card bg-darker p-4 rounded-[var(--radius-md)] border h-full flex flex-col">
                  <div className="border-b pb-3 mb-4">
                    <h4 className="font-bold text-[13px] flex items-center gap-2"><Sliders size={18} className="text-success" /> Explorer Port ODP</h4>
                    <span className="text-[11px] text-subtle">
                      {selectedOdpForPorts
                        ? `Menampilkan port untuk ${selectedOdpForPorts.name}`
                        : 'Pilih ODP di daftar untuk melihat dan memetakan port pelanggan.'}
                    </span>
                  </div>

                  {selectedOdpForPorts ? (
                    <div className="flex-1 flex flex-col">
                      <div className="odp-meta-info bg-dark p-3 rounded-[var(--radius-md)] mb-4 text-[11px] space-y-1">
                        <div className="flex justify-between"><strong>Nama ODP:</strong> <span>{selectedOdpForPorts.name}</span></div>
                        <div className="flex justify-between"><strong>Parent ODC:</strong> <span>{selectedOdpForPorts.odc?.name || 'Tidak ada'}</span></div>
                        <div className="flex justify-between"><strong>Total Port:</strong> <span>{selectedOdpForPorts.capacity} Port</span></div>
                      </div>

                      <div className="port-grid grid grid-cols-2 gap-3 overflow-y-auto max-h-100 pr-1">
                        {Array.from({ length: selectedOdpForPorts.capacity || 8 }).map((_, idx) => {
                          const portNum = idx + 1;
                          const linkedCust = selectedOdpForPorts.customers?.find((c) => c.odpPort === portNum);

                          return (
                            <div
                              key={portNum}
                              className={`port-item-box p-3 rounded-[var(--radius-md)] border flex flex-col justify-between cursor-pointer transition ${
                                linkedCust
                                  ? 'border-success bg-success-bg/10 hover:bg-success-bg/20'
                                  : 'border-dashed border-border bg-dark hover:border-slate-400'
                              }`}
                              onClick={() => handleOpenPortAction(portNum, linkedCust?.id, linkedCust?.attenuation ?? undefined)}
                            >
                              <div className="flex justify-between items-center mb-1.5">
                                <span className="port-number bg-muted text-foreground font-bold px-1.5 py-0.5 rounded-[var(--radius-sm)] text-[11px]">P-{portNum}</span>
                                <span className={`port-indicator w-2 h-2 rounded-full ${linkedCust ? 'bg-success' : 'bg-muted'}`}></span>
                              </div>

                              {linkedCust ? (
                                <div className="port-details min-w-0">
                                  <p className="font-bold text-[11px] text-primary truncate">{linkedCust.name}</p>
                                  <p className={`text-[10px] font-bold mt-1 ${Number(linkedCust.attenuation) < -25 ? 'text-danger' : Number(linkedCust.attenuation) < -22 ? 'text-warning' : 'text-success'}`}>
                                    {linkedCust.attenuation ? `${linkedCust.attenuation} dBm` : '-'}
                                  </p>
                                </div>
                              ) : (
                                <div className="port-details text-muted-foreground text-center py-1.5 text-[11px] flex items-center justify-center gap-1">
                                  <UserPlus size={12} /> Kosong
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center text-center text-subtle p-10">
                      <Database size={40} className="mb-3 opacity-35" />
                      <span>Belum ada ODP terpilih. Silakan klik tombol &quot;Kelola Port&quot; pada salah satu ODP di daftar ODP.</span>
                    </div>
                  )}

                </div>
              </div>

            </div>
          )}

          {/* Tab content 4: Dashboard NOC & SLA Router */}
          {activeTab === 'noc' && (
            <div className="noc-tab-content space-y-6">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 bg-dark p-4 rounded-[var(--radius-md)] border">
                <span className="text-[12px] text-subtle flex items-center gap-2">
                  <Activity className="text-primary animate-pulse" size={16} /> 
                  Monitoring kesehatan router otomatis (RTT Ping) terintegrasi dengan alert WhatsApp & Telegram.
                </span>
                <button 
                  className={`btn btn-primary btn-sm flex items-center gap-1.5`} 
                  onClick={handleTestPing}
                  disabled={pingTesting}
                >
                  <RefreshCw size={14} className={pingTesting ? 'animate-spin' : ''} />
                  {pingTesting ? 'Memeriksa...' : 'Test Ping Semua Router'}
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
                {/* Router List Sidebar */}
                <div className="lg:col-span-1 card bg-darker p-4 rounded-[var(--radius-md)] border h-fit space-y-3">
                  <h4 className="font-bold text-[11px] text-foreground uppercase tracking-wider mb-2">Daftar Router</h4>
                  {nocRouters.length === 0 ? (
                    <p className="text-[11px] text-subtle">Belum ada router terdaftar.</p>
                  ) : (
                    <div className="space-y-2">
                      {nocRouters.map((router) => {
                        const isSelected = selectedRouterForNoc === router.id;
                        const statusColor = router.status === 'ONLINE' ? 'text-success bg-success-bg/20' : 
                                            router.status === 'DEGRADED' ? 'text-warning bg-warning-bg/20' : 
                                            'text-danger bg-danger-bg/20';
                        return (
                          <div
                            key={router.id}
                            onClick={() => setSelectedRouterForNoc(router.id)}
                            className={`p-3 rounded-[var(--radius-md)] border cursor-pointer transition flex justify-between items-center ${
                              isSelected 
                                ? 'border-primary bg-primary-bg/10' 
                                : 'border-border bg-card hover:bg-dark'
                            }`}
                          >
                            <div className="min-w-0 mr-2">
                              <p className="font-semibold text-[11px] text-foreground truncate">{router.name}</p>
                              <p className="text-[10px] text-subtle truncate">{router.ipAddress || router.host}</p>
                            </div>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${statusColor} shrink-0`}>
                              {router.status || 'OFFLINE'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Stats & Charts Detail */}
                <div className="lg:col-span-3 space-y-6">
                  {selectedRouterForNoc ? (
                    nocLoading ? (
                      <div className="flex flex-col items-center justify-center py-20 text-subtle">
                        <RefreshCw className="animate-spin mb-3" size={32} />
                        <span>Memuat data performa router...</span>
                      </div>
                    ) : nocStats ? (
                      <>
                        {/* KPI Cards Row */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                          <div className="card bg-card border p-3 rounded-[var(--radius-md)]">
                            <span className="text-subtle text-[10px] font-bold uppercase block tracking-wider">SLA 24 Jam</span>
                            <h4 className={`text-[16px] font-black mt-1 ${nocStats.sla24h >= 99 ? 'text-success' : nocStats.sla24h >= 95 ? 'text-warning' : 'text-danger'}`}>
                              {nocStats.sla24h}%
                            </h4>
                            <span className="text-[10px] text-subtle block mt-0.5">Uptime Konektivitas</span>
                          </div>

                          <div className="card bg-card border p-3 rounded-[var(--radius-md)]">
                            <span className="text-subtle text-[10px] font-bold uppercase block tracking-wider">SLA 7 Hari</span>
                            <h4 className={`text-[16px] font-black mt-1 ${nocStats.sla7d >= 99 ? 'text-success' : nocStats.sla7d >= 95 ? 'text-warning' : 'text-danger'}`}>
                              {nocStats.sla7d}%
                            </h4>
                            <span className="text-[10px] text-subtle block mt-0.5">Kumulatif Seminggu</span>
                          </div>

                          <div className="card bg-card border p-3 rounded-[var(--radius-md)]">
                            <span className="text-subtle text-[10px] font-bold uppercase block tracking-wider">Avg Latency (24j)</span>
                            <h4 className={`text-[16px] font-black mt-1 ${nocStats.avgLatency24h < 50 ? 'text-success' : nocStats.avgLatency24h < 150 ? 'text-warning' : 'text-danger'}`}>
                              {nocStats.avgLatency24h} ms
                            </h4>
                            <span className="text-[10px] text-subtle block mt-0.5">Respons Rata-rata</span>
                          </div>

                          <div className="card bg-card border p-3 rounded-[var(--radius-md)]">
                            <span className="text-subtle text-[10px] font-bold uppercase block tracking-wider">Avg Packet Loss</span>
                            <h4 className={`text-[16px] font-black mt-1 ${nocStats.avgPacketLoss24h < 1 ? 'text-success' : nocStats.avgPacketLoss24h < 5 ? 'text-warning' : 'text-danger'}`}>
                              {nocStats.avgPacketLoss24h}%
                            </h4>
                            <span className="text-[10px] text-subtle block mt-0.5">Loss Rata-rata</span>
                          </div>
                        </div>

                        {/* Charts Grid */}
                        <div className="card bg-card border p-4 rounded-[var(--radius-md)] space-y-4">
                          <div>
                            <h4 className="text-[11px] font-bold text-foreground">Grafik Latensi Jaringan (24 Jam Terakhir)</h4>
                            <p className="text-[10px] text-subtle">Menampilkan performa RTT ping millisecond router</p>
                          </div>
                          <div className="w-full h-[220px]">
                            {nocStats.logs && nocStats.logs.length > 0 ? (
                              <ResponsiveContainer width="100%" height="100%">
                                <AreaChart
                                  data={nocStats.logs.map((l) => ({
                                    time: new Date(l.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                                    latency: l.status === 'offline' ? 0 : l.latency,
                                    packetLoss: l.packetLoss
                                  }))}
                                  margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                                >
                                  <defs>
                                    <linearGradient id="colorLatency" x1="0" y1="0" x2="0" y2="1">
                                      <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.2}/>
                                      <stop offset="95%" stopColor="var(--primary)" stopOpacity={0}/>
                                    </linearGradient>
                                  </defs>
                                  <CartesianGrid strokeDasharray="3 3" className="stroke-border opacity-50" vertical={false} />
                                  <XAxis
                                    dataKey="time"
                                    tickLine={false}
                                    axisLine={false}
                                    className="text-[10px] fill-muted-foreground font-medium"
                                    dy={10}
                                  />
                                  <YAxis
                                    tickLine={false}
                                    axisLine={false}
                                    className="text-[10px] fill-muted-foreground font-medium"
                                    tickFormatter={(v) => `${v}ms`}
                                  />
                                  <ChartTooltip
                                    contentStyle={{
                                      backgroundColor: 'var(--card)',
                                      borderColor: 'var(--border)',
                                      borderRadius: '8px',
                                      color: 'var(--foreground)',
                                      fontSize: '11px',
                                    }}
                                    formatter={(value) => [`${value} ms`, 'Latensi']}
                                    labelClassName="text-foreground font-semibold mb-1"
                                  />
                                  <Area
                                    type="monotone"
                                    dataKey="latency"
                                    stroke="var(--primary)"
                                    strokeWidth={2}
                                    fillOpacity={1}
                                    fill="url(#colorLatency)"
                                  />
                                </AreaChart>
                              </ResponsiveContainer>
                            ) : (
                              <div className="flex items-center justify-center h-full text-[11px] text-subtle">
                                Belum ada data grafik yang terekam.
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Recent Logs Table */}
                        <div className="card bg-card border p-4 rounded-[var(--radius-md)] space-y-3">
                          <h4 className="text-[11px] font-bold text-foreground">Log Aktivitas Ping Terbaru</h4>
                          <div className="overflow-x-auto">
                            <table className="table w-full text-[11px]">
                              <thead>
                                <tr className="border-b text-subtle">
                                  <th className="text-left pb-2">Waktu</th>
                                  <th className="text-left pb-2">Status</th>
                                  <th className="text-right pb-2">Latensi</th>
                                  <th className="text-right pb-2">Packet Loss</th>
                                </tr>
                              </thead>
                              <tbody>
                                {nocStats.logs && nocStats.logs.length > 0 ? (
                                  [...nocStats.logs].reverse().slice(0, 10).map((log) => {
                                    const logStatusColor = log.status === 'online' ? 'text-success bg-success-bg/15' :
                                                           log.status === 'degraded' ? 'text-warning bg-warning-bg/15' :
                                                           'text-danger bg-danger-bg/15';
                                    return (
                                      <tr key={log.id} className="border-b hover:bg-dark/20">
                                        <td className="py-2 text-subtle">
                                          {new Date(log.createdAt).toLocaleString('id-ID', {
                                            day: '2-digit',
                                            month: '2-digit',
                                            hour: '2-digit',
                                            minute: '2-digit',
                                            second: '2-digit'
                                          })}
                                        </td>
                                        <td className="py-2">
                                          <span className={`px-2 py-0.5 rounded-[var(--radius-sm)] font-bold uppercase text-[9px] ${logStatusColor}`}>
                                            {log.status}
                                          </span>
                                        </td>
                                        <td className="py-2 text-right font-semibold">
                                          {log.status === 'offline' ? '-' : `${log.latency} ms`}
                                        </td>
                                        <td className="py-2 text-right font-semibold">
                                          {log.packetLoss}%
                                        </td>
                                      </tr>
                                    );
                                  })
                                ) : (
                                  <tr>
                                    <td colSpan={4} className="text-center py-5 text-subtle">
                                      Belum ada log ping.
                                    </td>
                                  </tr>
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-col items-center justify-center py-20 text-subtle">
                        <span>Gagal memuat statistik.</span>
                      </div>
                    )
                  ) : (
                    <div className="flex flex-col items-center justify-center py-20 text-subtle bg-card border rounded-[var(--radius-md)]">
                      <Server size={40} className="mb-3 opacity-35" />
                      <span>Silakan pilih router di daftar untuk melihat status detail NOC.</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Tab content 5: IPAM & DHCP Pool */}
          {activeTab === 'ipam' && (
            <div className="ipam-tab-content space-y-6">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 bg-dark p-4 rounded-[var(--radius-md)] border">
                <span className="text-[12px] text-subtle flex items-center gap-2">
                  <Database className="text-primary" size={16} />
                  Manajemen Alamat IP (IPAM) memetakan alokasi IP Address dari DHCP server lease dan PPP active connection.
                </span>
                <button 
                  className="btn btn-ghost btn-sm flex items-center gap-1.5" 
                  onClick={() => { setIpamPoolsFor(null); fetchIpamPools(selectedRouterForIpam); }}
                  disabled={ipamLoading}
                >
                  <RefreshCw size={14} className={ipamLoading ? 'animate-spin' : ''} />
                  Segarkan Data Pool
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
                {/* Router List Sidebar */}
                <div className="lg:col-span-1 card bg-darker p-4 rounded-[var(--radius-md)] border h-fit space-y-3">
                  <h4 className="font-bold text-[11px] text-foreground uppercase tracking-wider mb-2">Pilih Router</h4>
                  {nocRouters.length === 0 ? (
                    <p className="text-[11px] text-subtle">Belum ada router terdaftar.</p>
                  ) : (
                    <div className="space-y-2">
                      {nocRouters.map((router) => {
                        const isSelected = selectedRouterForIpam === router.id;
                        return (
                          <div
                            key={router.id}
                            onClick={() => setSelectedRouterForIpam(router.id)}
                            className={`p-3 rounded-[var(--radius-md)] border cursor-pointer transition flex justify-between items-center ${
                              isSelected 
                                ? 'border-primary bg-primary-bg/10' 
                                : 'border-border bg-card hover:bg-dark'
                            }`}
                          >
                            <div className="min-w-0 mr-2">
                              <p className="font-semibold text-[11px] text-foreground truncate">{router.name}</p>
                              <p className="text-[10px] text-subtle truncate">{router.ipAddress || router.host}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Pool utilization circular progress & tables */}
                <div className="lg:col-span-3 space-y-6">
                  {selectedRouterForIpam ? (
                    ipamLoading ? (
                      <div className="flex flex-col items-center justify-center py-20 text-subtle">
                        <RefreshCw className="animate-spin mb-3" size={32} />
                        <span>Memuat informasi IP pool & alokasi IP...</span>
                      </div>
                    ) : ipamPools.length > 0 ? (
                      <>
                        {/* Gauge Chart Grid */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          {ipamPools.map((pool) => {
                            const percentage = pool.utilization;
                            const radius = 40;
                            const strokeWidth = 8;
                            const circumference = 2 * Math.PI * radius;
                            const strokeDashoffset = circumference - (percentage / 100) * circumference;
                            
                            let strokeColor = '#10b981'; // success
                            let badgeBg = 'rgba(16, 185, 129, 0.15)';
                            let badgeText = 'text-success';
                            
                            if (percentage >= 90) {
                              strokeColor = '#ef4444'; // danger
                              badgeBg = 'rgba(239, 68, 68, 0.15)';
                              badgeText = 'text-danger animate-pulse';
                            } else if (percentage >= 75) {
                              strokeColor = '#f59e0b'; // warning
                              badgeBg = 'rgba(245, 158, 11, 0.15)';
                              badgeText = 'text-warning';
                            }

                            return (
                              <div key={pool.name} className="card bg-card border p-4 rounded-[var(--radius-md)] flex flex-col justify-between items-center text-center space-y-4">
                                <div>
                                  <h4 className="font-bold text-[12px] text-foreground mb-1">{pool.name}</h4>
                                  <span className="text-[10px] text-subtle font-mono">{pool.ranges}</span>
                                </div>

                                {/* Circular Gauge SVG */}
                                <div className="relative flex items-center justify-center w-28 h-28">
                                  <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                                    <circle
                                      cx="50"
                                      cy="50"
                                      r={radius}
                                      stroke="rgba(255, 255, 255, 0.1)"
                                      strokeWidth={strokeWidth}
                                      fill="transparent"
                                    />
                                    <circle
                                      cx="50"
                                      cy="50"
                                      r={radius}
                                      stroke={strokeColor}
                                      strokeWidth={strokeWidth}
                                      strokeDasharray={circumference}
                                      strokeDashoffset={strokeDashoffset}
                                      strokeLinecap="round"
                                      fill="transparent"
                                      className="transition-all duration-500 ease-out"
                                    />
                                  </svg>
                                  <div className="absolute text-center">
                                    <span className="text-[13px] font-black block">{percentage}%</span>
                                    <span className="text-[8px] text-subtle block uppercase tracking-wider font-bold">Terpakai</span>
                                  </div>
                                </div>

                                <div className="w-full border-t pt-3 grid grid-cols-3 gap-2 text-[11px]">
                                  <div>
                                    <span className="text-subtle block">Total IP</span>
                                    <span className="font-bold text-foreground">{pool.total}</span>
                                  </div>
                                  <div>
                                    <span className="text-subtle block">Terpakai</span>
                                    <span className="font-bold text-primary">{pool.used}</span>
                                  </div>
                                  <div>
                                    <span className="text-subtle block">Bebas</span>
                                    <span className="font-bold text-success">{pool.free}</span>
                                  </div>
                                </div>

                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${badgeBg} ${badgeText}`}>
                                  {percentage >= 90 ? 'CRITICAL (>90%)' : percentage >= 75 ? 'WARNING (>75%)' : 'NORMAL'}
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        {/* Detail Table */}
                        <div className="card bg-card border p-4 rounded-[var(--radius-md)] space-y-3">
                          <h4 className="text-[11px] font-bold text-foreground">Detail Kapasitas IP Address Pool</h4>
                          <div className="overflow-x-auto">
                            <table className="table w-full text-[11px]">
                              <thead>
                                <tr className="border-b text-subtle">
                                  <th className="text-left pb-2">Nama Pool</th>
                                  <th className="text-left pb-2">Rentang IP</th>
                                  <th className="text-right pb-2">Total IP</th>
                                  <th className="text-right pb-2">Terpakai</th>
                                  <th className="text-right pb-2">Bebas</th>
                                  <th className="text-right pb-2">Utilisasi</th>
                                </tr>
                              </thead>
                              <tbody>
                                {ipamPools.map((pool) => (
                                  <tr key={pool.name} className="border-b hover:bg-dark/20">
                                    <td className="py-2 font-bold text-foreground">{pool.name}</td>
                                    <td className="py-2 font-mono text-subtle">{pool.ranges}</td>
                                    <td className="py-2 text-right">{pool.total}</td>
                                    <td className="py-2 text-right text-primary font-semibold">{pool.used}</td>
                                    <td className="py-2 text-right text-success font-semibold">{pool.free}</td>
                                    <td className="py-2 text-right font-bold">
                                      <span className={pool.utilization >= 90 ? 'text-danger' : pool.utilization >= 75 ? 'text-warning' : 'text-success'}>
                                        {pool.utilization}%
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-col items-center justify-center py-20 text-subtle bg-card border rounded-[var(--radius-md)]">
                        <Database size={40} className="mb-3 opacity-35" />
                        <span>Tidak ada IP Pool yang terdeteksi di router ini.</span>
                      </div>
                    )
                  ) : (
                    <div className="flex flex-col items-center justify-center py-20 text-subtle bg-card border rounded-[var(--radius-md)]">
                      <Server size={40} className="mb-3 opacity-35" />
                      <span>Silakan pilih router di daftar untuk melihat status alokasi IPAM.</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>



        {/* MODALS */}

        {/* ODC Create/Edit Modal */}
        {showOdcModal && (
          <div className="modal-overlay flex items-center justify-center">
            <div className="modal-content card max-w-md w-full animate-scale-up">
              <div className="flex justify-between items-center border-b pb-3 mb-4">
                <h3 className="font-bold text-[13px]">{odcModalMode === 'edit' ? '✏️ Edit ODC Site' : '🏢 Tambah ODC Site'}</h3>
                <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setShowOdcModal(false)}><X size={18} /></button>
              </div>
              <form onSubmit={handleOdcSubmit} className="space-y-3">
                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Nama ODC <span className="text-danger">*</span></label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. ODC-PUSAT-01"
                    value={odcForm.name}
                    onChange={(e) => setOdcForm({ ...odcForm, name: e.target.value })}
                    className="form-control w-full"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Lokasi / Alamat</label>
                  <input
                    type="text"
                    placeholder="e.g. NOC Pusat - Jember"
                    value={odcForm.location}
                    onChange={(e) => setOdcForm({ ...odcForm, location: e.target.value })}
                    className="form-control w-full"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="form-group">
                    <label className="form-label block mb-1 font-semibold text-[11px]">Latitude</label>
                    <input
                      type="number"
                      step="any"
                      placeholder="e.g. -8.1721"
                      value={odcForm.lat}
                      onChange={(e) => setOdcForm({ ...odcForm, lat: e.target.value })}
                      className="form-control w-full"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label block mb-1 font-semibold text-[11px]">Longitude</label>
                    <input
                      type="number"
                      step="any"
                      placeholder="e.g. 113.7003"
                      value={odcForm.lng}
                      onChange={(e) => setOdcForm({ ...odcForm, lng: e.target.value })}
                      className="form-control w-full"
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Kapasitas Core (Splices)</label>
                  <select
                    value={odcForm.capacity}
                    onChange={(e) => setOdcForm({ ...odcForm, capacity: e.target.value })}
                    className="form-control w-full"
                  >
                    <option value="12">12 Core</option>
                    <option value="24">24 Core</option>
                    <option value="48">48 Core</option>
                    <option value="96">96 Core</option>
                    <option value="144">144 Core</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Catatan Tambahan</label>
                  <textarea
                    placeholder="Notes..."
                    value={odcForm.notes}
                    onChange={(e) => setOdcForm({ ...odcForm, notes: e.target.value })}
                    className="form-control w-full"
                    rows={2}
                  />
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t mt-4">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowOdcModal(false)}>Batal</button>
                  <button type="submit" className="btn btn-primary btn-sm">Simpan</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ODP Create/Edit Modal */}
        {showOdpModal && (
          <div className="modal-overlay flex items-center justify-center">
            <div className="modal-content card max-w-md w-full animate-scale-up">
              <div className="flex justify-between items-center border-b pb-3 mb-4">
                <h3 className="font-bold text-[13px]">{odpModalMode === 'edit' ? '✏️ Edit ODP Box' : '⚡ Tambah ODP Box'}</h3>
                <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setShowOdpModal(false)}><X size={18} /></button>
              </div>
              <form onSubmit={handleOdpSubmit} className="space-y-3">
                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Nama ODP <span className="text-danger">*</span></label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. ODP-PATRANG-01"
                    value={odpForm.name}
                    onChange={(e) => setOdpForm({ ...odpForm, name: e.target.value })}
                    className="form-control w-full"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Hubungkan ke ODC Parent</label>
                  <select
                    value={odpForm.odcId}
                    onChange={(e) => setOdpForm({ ...odpForm, odcId: e.target.value })}
                    className="form-control w-full"
                  >
                    <option value="">-- Tanpa Hubungan ODC --</option>
                    {odcs.map(o => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Lokasi / Alamat</label>
                  <input
                    type="text"
                    placeholder="e.g. Jl. Flamboyan - Sumbersari"
                    value={odpForm.location}
                    onChange={(e) => setOdpForm({ ...odpForm, location: e.target.value })}
                    className="form-control w-full"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="form-group">
                    <label className="form-label block mb-1 font-semibold text-[11px]">Latitude</label>
                    <input
                      type="number"
                      step="any"
                      placeholder="e.g. -8.1582"
                      value={odpForm.lat}
                      onChange={(e) => setOdpForm({ ...odpForm, lat: e.target.value })}
                      className="form-control w-full"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label block mb-1 font-semibold text-[11px]">Longitude</label>
                    <input
                      type="number"
                      step="any"
                      placeholder="e.g. 113.7029"
                      value={odpForm.lng}
                      onChange={(e) => setOdpForm({ ...odpForm, lng: e.target.value })}
                      className="form-control w-full"
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Kapasitas Port Pelanggan</label>
                  <select
                    value={odpForm.capacity}
                    onChange={(e) => setOdpForm({ ...odpForm, capacity: e.target.value })}
                    className="form-control w-full"
                  >
                    <option value="4">4 Port (1:4 Splitter)</option>
                    <option value="8">8 Port (1:8 Splitter)</option>
                    <option value="16">16 Port (1:16 Splitter)</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Catatan Tambahan</label>
                  <textarea
                    placeholder="Notes..."
                    value={odpForm.notes}
                    onChange={(e) => setOdpForm({ ...odpForm, notes: e.target.value })}
                    className="form-control w-full"
                    rows={2}
                  />
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t mt-4">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowOdpModal(false)}>Batal</button>
                  <button type="submit" className="btn btn-primary btn-sm">Simpan</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Port Configuration Action Modal */}
        {portActionModal && (
          <div className="modal-overlay flex items-center justify-center">
            <div className="modal-content card max-w-sm w-full animate-scale-up">
              <div className="flex justify-between items-center border-b pb-3 mb-4">
                <h3 className="font-bold text-[13px]">⚡ Konfigurasi Port {portActionModal.portNumber}</h3>
                <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setPortActionModal(null)}><X size={18} /></button>
              </div>
              <form onSubmit={handleSavePort} className="space-y-3">
                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Hubungkan Pelanggan PPPoE</label>
                  <select
                    value={selectedCustomerForPort}
                    onChange={(e) => setSelectedCustomerForPort(e.target.value)}
                    className="form-control w-full"
                  >
                    <option value="">-- Kosongkan / Putus Koneksi --</option>
                    {/* Show already connected customer as an option, plus all unmapped customers */}
                    {portActionModal.currentCustomerId && (() => {
                      // Try to find current customer in either mapped or independent pools
                      const curr = odps.flatMap(o => o.customers || []).find((c) => c.id === portActionModal.currentCustomerId) 
                        || independentCustomers.find((c) => c.id === portActionModal.currentCustomerId);
                      return curr ? <option key={curr.id} value={curr.id}>{curr.name} (Pelanggan Saat Ini)</option> : null;
                    })()}
                    {independentCustomers.map(cust => (
                      <option key={cust.id} value={cust.id}>{cust.name} ({cust.pppoeUser || 'Hotspot'})</option>
                    ))}
                  </select>
                  <span className="text-[10px] text-subtle mt-1 block">Hanya menampilkan pelanggan yang belum terhubung ke port ODP manapun.</span>
                </div>
                
                {selectedCustomerForPort && (
                  <div className="form-group animate-fade-in">
                    <label className="form-label block mb-1 font-semibold text-[11px]">Redaman Kabel (dBm)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="-40"
                      max="0"
                      required
                      placeholder="e.g. -19.5"
                      value={attenuationInput}
                      onChange={(e) => setAttenuationInput(e.target.value)}
                      className="form-control w-full"
                    />
                    <div className="attenuation-indicators flex justify-between text-[10px] font-bold mt-1">
                      <span className="text-success">&gt; -22.0 Excellent</span>
                      <span className="text-warning">-22.0 to -25.0 Warning</span>
                      <span className="text-danger">&lt; -25.0 Critical</span>
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-3 border-t mt-4">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPortActionModal(null)}>Batal</button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
                    {loading ? 'Menyimpan...' : 'Simpan Koneksi'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
