// Shapes returned by /api/network/*, /api/routers and the router stats
// endpoints, as consumed by the network dashboard.

export interface OdpCustomer {
  id: string;
  name: string;
  status: string;
  odpPort: number | null;
  attenuation: number | null;
  lat?: number | null;
  lng?: number | null;
  address?: string | null;
  pppoeUser?: string | null;
  package?: { name: string; price?: number } | null;
}

export interface Odc {
  id: string;
  name: string;
  location: string | null;
  lat: number | null;
  lng: number | null;
  capacity: number;
  notes: string | null;
  _count?: { odps: number };
}

export interface Odp extends Omit<Odc, '_count'> {
  odcId: string | null;
  odc?: { name: string } | null;
  customers?: OdpCustomer[];
}

export interface TopologyNode {
  id: string;
  name: string;
  type: 'noc' | 'odc' | 'odp' | 'customer';
  location?: string | null;
  capacity?: number;
  status?: string;
  port?: number | null;
  attenuation?: number | null;
  pppoeUser?: string | null;
  packageName?: string;
  children?: TopologyNode[];
  // Filled in by the SVG layout pass.
  totalHeight?: number;
  x?: number;
  y?: number;
}

/** A topology node placed on the SVG canvas. */
export interface LayoutNode extends Omit<TopologyNode, 'x' | 'y' | 'children'> {
  x: number;
  y: number;
  collapsed: boolean;
  hasChildren: boolean;
  rawNode: TopologyNode;
}

export interface LayoutLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  strokeColor: string;
  isGlow: boolean;
  strokeDasharray?: string;
}

export interface NocRouter {
  id: string;
  name: string;
  host?: string;
  ipAddress?: string;
  status?: string;
}

export interface PingLog {
  id: string;
  status: string;
  latency: number;
  packetLoss: number;
  createdAt: string;
}

export interface NocStats {
  routerName: string;
  sla24h: number;
  sla7d: number;
  avgLatency24h: number;
  avgPacketLoss24h: number;
  logs: PingLog[];
}

export interface IpPool {
  name: string;
  ranges: string;
  total: number;
  used: number;
  free: number;
  utilization: number;
}
