import { OltClient, OltSystemInfo, UnconfiguredOnt, OntRegisterParams, OntStatusInfo } from '../types';

// Stateful in-memory stores for simulation
let unconfiguredOnts: UnconfiguredOnt[] = [
  { sn: 'ZTEGC1234567', ponPort: '1/1/1' },
  { sn: 'ZTEGC7654321', ponPort: '1/1/1' },
  { sn: 'HWTC11223344', ponPort: '1/1/2' },
  { sn: 'VSOL99887766', ponPort: '1/1/3' },
];

const registeredOnts: Record<string, OntStatusInfo & { onuType: string; sn: string; vlan: number }> = {
  '1/1/1:1': {
    status: 'online',
    rxPower: -19.4,
    txPower: 2.1,
    uptime: '12 days, 3 hours',
    onuType: 'F609',
    sn: 'ZTEGCAABBCCD',
    vlan: 100
  },
  '1/1/1:2': {
    status: 'offline',
    rxPower: null,
    txPower: null,
    uptime: null,
    onuType: 'F660',
    sn: 'ZTEGC9988776',
    vlan: 100
  },
  '1/1/2:1': {
    status: 'los',
    rxPower: null,
    txPower: null,
    uptime: null,
    onuType: 'HG8245H',
    sn: 'HWTC12341234',
    vlan: 200
  }
};

export class SimulationOltClient implements OltClient {
  private isConnected = false;

  async connect(): Promise<void> {
    await new Promise((r) => setTimeout(r, 500));
    this.isConnected = true;
  }

  async disconnect(): Promise<void> {
    this.isConnected = false;
  }

  async ping(): Promise<boolean> {
    await new Promise((r) => setTimeout(r, 300));
    return true;
  }

  async getSystemInfo(): Promise<OltSystemInfo> {
    await new Promise((r) => setTimeout(r, 500));
    return {
      hostname: 'Simulation-OLT-C320',
      version: 'V2.1.0_Simulation',
      uptime: '15 days, 4 hours, 23 minutes',
      cpuUsage: 12.5,
      memUsage: 34.1,
      temperature: 41.5,
    };
  }

  async getUnconfiguredOnts(): Promise<UnconfiguredOnt[]> {
    await new Promise((r) => setTimeout(r, 800));
    return unconfiguredOnts;
  }

  async registerOnt(params: OntRegisterParams, onAdded?: () => void): Promise<void> {
    await new Promise((r) => setTimeout(r, 1500));
    onAdded?.();
    
    // Remove from unconfigured list
    unconfiguredOnts = unconfiguredOnts.filter((o) => o.sn !== params.sn);
    
    // Add to registered list
    const key = `${params.ponPort}:${params.onuId}`;
    registeredOnts[key] = {
      status: 'online',
      rxPower: parseFloat((-19.5 - Math.random() * 5).toFixed(2)), // -19.5 to -24.5 dBm
      txPower: parseFloat((1.8 + Math.random() * 2).toFixed(2)),
      uptime: '0 hours, 1 minute',
      onuType: params.onuType,
      sn: params.sn,
      vlan: params.vlan,
    };
  }

  async deleteOnt(ponPort: string, onuId: number): Promise<void> {
    await new Promise((r) => setTimeout(r, 1000));
    const key = `${ponPort}:${onuId}`;
    const deleted = registeredOnts[key];
    if (deleted) {
      // Put back to unconfigured list
      unconfiguredOnts.push({
        sn: deleted.sn,
        ponPort: ponPort,
      });
      delete registeredOnts[key];
    }
  }

  async getOntStatus(ponPort: string, onuId: number): Promise<OntStatusInfo> {
    await new Promise((r) => setTimeout(r, 600));
    const key = `${ponPort}:${onuId}`;
    const ont = registeredOnts[key];
    if (!ont) {
      return {
        status: 'offline',
        rxPower: null,
        txPower: null,
        uptime: null,
      };
    }
    
    // Randomly update RX Power slightly to simulate live tracking
    if (ont.rxPower !== null && ont.status === 'online') {
      ont.rxPower = parseFloat((ont.rxPower + (Math.random() - 0.5) * 0.2).toFixed(2));
    }
    
    return {
      status: ont.status,
      rxPower: ont.rxPower,
      txPower: ont.txPower,
      uptime: ont.uptime,
    };
  }

  async rebootOnt(ponPort: string, onuId: number): Promise<void> {
    await new Promise((r) => setTimeout(r, 1200));
    const key = `${ponPort}:${onuId}`;
    const ont = registeredOnts[key];
    if (ont) {
      const oldRx = ont.rxPower;
      const oldTx = ont.txPower;
      
      ont.status = 'offline';
      ont.rxPower = null;
      ont.txPower = null;
      ont.uptime = null;
      
      // Simulate going back online after 10 seconds
      setTimeout(() => {
        if (registeredOnts[key]) {
          registeredOnts[key].status = 'online';
          registeredOnts[key].rxPower = oldRx || -20.2;
          registeredOnts[key].txPower = oldTx || 2.1;
          registeredOnts[key].uptime = '0 hours, 0 minutes';
        }
      }, 10000);
    }
  }
}
