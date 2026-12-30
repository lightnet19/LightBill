export interface UnconfiguredOnt {
  sn: string;
  ponPort: string;
}

export interface OntStatusInfo {
  status: 'online' | 'offline' | 'los';
  rxPower: number | null; // in dBm
  txPower: number | null; // in dBm
  uptime: string | null;
}

export interface OntRegisterParams {
  sn: string;
  ponPort: string;
  onuId: number;
  onuType: string;
  vlan: number;
  lineProfile?: string;
  srvProfile?: string;
  
  // ZTP Advanced parameters
  omciMode?: 'router' | 'bridge';
  pppoeUser?: string;
  pppoePass?: string;
  enableHotspot?: boolean;
  hotspotVlan?: number;
  hotspotSsid?: string;
}

export interface OltSystemInfo {
  hostname: string;
  version: string;
  uptime: string | null;
  cpuUsage?: number;
  memUsage?: number;
  temperature?: number;
}

export interface OltClient {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  ping(): Promise<boolean>;
  getSystemInfo(): Promise<OltSystemInfo>;
  getUnconfiguredOnts(): Promise<UnconfiguredOnt[]>;
  /**
   * `onAdded` runs once the OLT accepted the ONU itself. A failure before that
   * leaves nothing to undo: the ONU number may belong to another customer.
   */
  registerOnt(params: OntRegisterParams, onAdded?: () => void): Promise<void>;
  deleteOnt(ponPort: string, onuId: number): Promise<void>;
  getOntStatus(ponPort: string, onuId: number): Promise<OntStatusInfo>;
  getOntStatusBulk?(onts: { ponPort: string; onuId: number }[]): Promise<Record<string, OntStatusInfo>>;
  rebootOnt(ponPort: string, onuId: number): Promise<void>;
}
