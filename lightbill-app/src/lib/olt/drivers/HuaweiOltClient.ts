import { OltClient, OltSystemInfo, UnconfiguredOnt, OntRegisterParams, OntStatusInfo } from '../types';
import { TelnetSession } from '../TelnetSession';
import { SshSession } from '../SshSession';
import { BridgeSession } from '../BridgeSession';

export class HuaweiOltClient implements OltClient {
  private host: string;
  private port: number;
  private username: string;
  private password?: string;
  private enablePass?: string;
  private protocol: 'telnet' | 'ssh';
  private connectMode: 'direct' | 'vpn' | 'bridge';
  private agentUrl?: string;
  private agentToken?: string;
  
  private telnetSession: TelnetSession | null = null;
  private sshSession: SshSession | null = null;
  private bridgeSession: BridgeSession | null = null;
  private isConnected = false;

  constructor(config: {
    host: string;
    port: number;
    username: string;
    password?: string;
    enablePass?: string;
    protocol: string;
    connectMode?: string;
    agentUrl?: string;
    agentToken?: string;
  }) {
    this.host = config.host;
    this.port = config.port;
    this.username = config.username;
    this.password = config.password;
    this.enablePass = config.enablePass;
    this.protocol = config.protocol === 'ssh' ? 'ssh' : 'telnet';
    this.connectMode = (['direct', 'vpn', 'bridge'] as const).find((m) => m === config.connectMode) ?? 'direct';
    this.agentUrl = config.agentUrl;
    this.agentToken = config.agentToken;
  }

  async connect(): Promise<void> {
    const promptRegex = /#|>$/;
    if (this.connectMode === 'bridge') {
      if (!this.agentUrl || !this.agentToken) {
        throw new Error('Bridge URL and Token are required for bridge mode');
      }
      this.bridgeSession = new BridgeSession(this.agentUrl, this.agentToken, this.host, this.port, this.protocol, promptRegex);
      await this.bridgeSession.connect({
        username: this.username,
        password: this.password,
      });

      // Escalate to enable mode if user mode
      const promptCheck = await this.bridgeSession.sendCommand('\n');
      if (promptCheck.includes('>')) {
        await this.bridgeSession.sendCommand('enable', /Password:/i);
        await this.bridgeSession.sendCommand(this.enablePass || '', promptRegex);
      }
      
      // Enter config mode
      await this.bridgeSession.sendCommand('config', promptRegex);
      
      // Disable interactive confirmation and pagination
      try {
        await this.bridgeSession.sendCommand('undo smart', promptRegex);
      } catch {}
      try {
        await this.bridgeSession.sendCommand('scroll 512', promptRegex);
      } catch {}
    } else if (this.protocol === 'telnet') {
      this.telnetSession = new TelnetSession(this.host, this.port, promptRegex);
      await this.telnetSession.connect({
        username: this.username,
        password: this.password,
      });

      // Escalate to enable mode if user mode
      const promptCheck = await this.telnetSession.sendCommand('\n');
      if (promptCheck.includes('>')) {
        await this.telnetSession.sendCommand('enable', /Password:/i);
        await this.telnetSession.sendCommand(this.enablePass || '', promptRegex);
      }
      
      // Enter config mode
      await this.telnetSession.sendCommand('config', promptRegex);
      
      // Disable interactive confirmation and pagination
      try {
        await this.telnetSession.sendCommand('undo smart', promptRegex);
      } catch {}
      try {
        await this.telnetSession.sendCommand('scroll 512', promptRegex);
      } catch {}
    } else {
      this.sshSession = new SshSession(this.host, this.port, promptRegex);
      await this.sshSession.connect({
        username: this.username,
        password: this.password,
      });

      // Escalate to enable mode if user mode
      const promptCheck = await this.sshSession.sendCommand('\n');
      if (promptCheck.includes('>')) {
        await this.sshSession.sendCommand('enable', /Password:/i);
        await this.sshSession.sendCommand(this.enablePass || '', promptRegex);
      }

      // Enter config mode
      await this.sshSession.sendCommand('config', promptRegex);

      try {
        await this.sshSession.sendCommand('undo smart', promptRegex);
      } catch {}
      try {
        await this.sshSession.sendCommand('scroll 512', promptRegex);
      } catch {}
    }
    this.isConnected = true;
  }

  async disconnect(): Promise<void> {
    if (this.bridgeSession) {
      await this.bridgeSession.disconnect();
      this.bridgeSession = null;
    }
    if (this.telnetSession) {
      await this.telnetSession.disconnect();
      this.telnetSession = null;
    }
    if (this.sshSession) {
      await this.sshSession.disconnect();
      this.sshSession = null;
    }
    this.isConnected = false;
  }

  private async execute(cmd: string, customPrompt?: RegExp): Promise<string> {
    if (!this.isConnected) {
      await this.connect();
    }
    if (this.connectMode === 'bridge' && this.bridgeSession) {
      return await this.bridgeSession.sendCommand(cmd, customPrompt);
    }
    if (this.protocol === 'telnet' && this.telnetSession) {
      return await this.telnetSession.sendCommand(cmd, customPrompt);
    } else if (this.protocol === 'ssh' && this.sshSession) {
      return await this.sshSession.sendCommand(cmd, customPrompt);
    }
    throw new Error('OLT Client not connected');
  }

  async ping(): Promise<boolean> {
    try {
      const output = await this.execute('display time');
      return output.includes(':') || output.includes('-');
    } catch {
      return false;
    }
  }

  async getSystemInfo(): Promise<OltSystemInfo> {
    const output = await this.execute('display version');
    const hostnameOutput = await this.execute('\n');
    
    // Parse version info
    const versionMatch = output.match(/(PRODUCT VERSION|Product Version):\s*([^\r\n]+)/i);
    const version = versionMatch ? versionMatch[2].trim() : 'MA5600 Series';
    
    // Clean hostname prompt
    const hostname = hostnameOutput.replace(/[<>#\(\)\r\n]/g, '').replace('config', '').trim() || 'Huawei-OLT';

    return {
      hostname,
      version,
      uptime: 'N/A',
    };
  }

  async getUnconfiguredOnts(): Promise<UnconfiguredOnt[]> {
    const output = await this.execute('display ont autofind all');
    const lines = output.split(/[\r\n]+/);
    const onts: UnconfiguredOnt[] = [];

    // Parse Huawei autofind output table
    for (const line of lines) {
      const match = line.match(/\s*\d+\s+(\d+\/\d+\/\d+)\s+\S+\s+([A-Z0-9]{12,16})/i);
      if (match) {
        onts.push({
          ponPort: match[1],
          sn: match[2],
        });
      }
    }
    return onts;
  }

  async registerOnt(params: OntRegisterParams): Promise<void> {
    const lp = params.lineProfile || 'default';
    const sp = params.srvProfile || 'default';

    // Parse PON Port (frame/slot/port)
    const parts = params.ponPort.split('/');
    let frame = '0', slot = '0', port = '0';
    if (parts.length === 3) {
      frame = parts[0];
      slot = parts[1];
      port = parts[2];
    } else if (parts.length === 2) {
      slot = parts[0];
      port = parts[1];
    }

    // Enter GPON interface mode
    await this.execute(`interface gpon ${frame}/${slot}`);
    
    // Register ONT
    await this.execute(
      `ont add ${port} ${params.onuId} sn-auth ${params.sn} omci ont-lineprofile-id ${lp} ont-srvprofile-id ${sp}`
    );
    
    // Quit to config mode
    await this.execute('quit');

    // Configure service port for VLAN
    // service-port vlan {vlan} gpon {f/s/p} ont {onuId} gemport 1 rx-ctag {vlan} tx-ctag {vlan}
    const servicePortIndex = Math.floor(Math.random() * 10000) + 1000; // Generate dummy / random free service port index
    await this.execute(
      `service-port ${servicePortIndex} vlan ${params.vlan} gpon ${frame}/${slot}/${port} ont ${params.onuId} gemport 1 rx-ctag ${params.vlan} tx-ctag ${params.vlan}`
    );
    
    await this.execute('save');
  }

  async deleteOnt(ponPort: string, onuId: number): Promise<void> {
    // Parse PON Port
    const parts = ponPort.split('/');
    let frame = '0', slot = '0', port = '0';
    if (parts.length === 3) {
      frame = parts[0];
      slot = parts[1];
      port = parts[2];
    } else if (parts.length === 2) {
      slot = parts[0];
      port = parts[1];
    }

    // Try to delete service-port first (needs to be searched or just deleted by ONT references)
    // Huawei OLT allows deleting service-port by ONT info:
    try {
      await this.execute(`undo service-port gpon ${frame}/${slot}/${port} ont ${onuId}`);
    } catch {
      // Ignore if no service port exists
    }

    // Enter GPON interface
    await this.execute(`interface gpon ${frame}/${slot}`);
    await this.execute(`ont delete ${port} ${onuId}`);
    await this.execute('quit');
    await this.execute('save');
  }

  async getOntStatus(ponPort: string, onuId: number): Promise<OntStatusInfo> {
    const parts = ponPort.split('/');
    let frame = '0', slot = '0', port = '0';
    if (parts.length === 3) {
      frame = parts[0];
      slot = parts[1];
      port = parts[2];
    } else if (parts.length === 2) {
      slot = parts[0];
      port = parts[1];
    }

    // 1. Get status info
    const infoOutput = await this.execute(`display ont info ${frame}/${slot} ${port} ${onuId}`);
    let status: 'online' | 'offline' | 'los' = 'offline';
    
    const runStateMatch = infoOutput.match(/Run state\s*:\s*([^\r\n]+)/i);
    if (runStateMatch) {
      const state = runStateMatch[1].trim().toLowerCase();
      if (state.includes('online')) {
        status = 'online';
      } else if (state.includes('los') || state.includes('lost') || state.includes('dying-gasp')) {
        status = 'los';
      }
    }

    let rxPower: number | null = null;
    let txPower: number | null = null;

    // 2. Get optical power if online
    if (status === 'online') {
      try {
        const opticalOutput = await this.execute(`display ont optical-info ${frame}/${slot} ${port} ${onuId}`);
        const rxMatch = opticalOutput.match(/Rx\s+optical\s+power\s*:\s*(-?[\d.]+)/i);
        const txMatch = opticalOutput.match(/Tx\s+optical\s+power\s*:\s*(-?[\d.]+)/i);
        
        if (rxMatch) rxPower = parseFloat(rxMatch[1]);
        if (txMatch) txPower = parseFloat(txMatch[1]);
      } catch {
        // optical info not supported or failed
      }
    }

    return {
      status,
      rxPower,
      txPower,
      uptime: null,
    };
  }

  async rebootOnt(ponPort: string, onuId: number): Promise<void> {
    const parts = ponPort.split('/');
    let frame = '0', slot = '0', port = '0';
    if (parts.length === 3) {
      frame = parts[0];
      slot = parts[1];
      port = parts[2];
    } else if (parts.length === 2) {
      slot = parts[0];
      port = parts[1];
    }

    await this.execute(`interface gpon ${frame}/${slot}`);
    await this.execute(`ont reset ${port} ${onuId}`);
    await this.execute('quit');
  }
}
