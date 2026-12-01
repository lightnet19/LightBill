import { OltClient, OltSystemInfo, UnconfiguredOnt, OntRegisterParams, OntStatusInfo } from '../types';
import { TelnetSession } from '../TelnetSession';
import { SshSession } from '../SshSession';
import { BridgeSession } from '../BridgeSession';

export class VsolOltClient implements OltClient {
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

      // Escalate to enable mode if needed
      const promptCheck = await this.bridgeSession.sendCommand('\n');
      if (promptCheck.includes('>')) {
        await this.bridgeSession.sendCommand('enable', /Password:/i);
        await this.bridgeSession.sendCommand(this.enablePass || '', promptRegex);
      }
      
      // Disable pagination
      await this.bridgeSession.sendCommand('terminal length 0', promptRegex);
    } else if (this.protocol === 'telnet') {
      this.telnetSession = new TelnetSession(this.host, this.port, promptRegex);
      await this.telnetSession.connect({
        username: this.username,
        password: this.password,
      });
      
      // Escalate to enable mode if needed
      const promptCheck = await this.telnetSession.sendCommand('\n');
      if (promptCheck.includes('>')) {
        await this.telnetSession.sendCommand('enable', /Password:/i);
        await this.telnetSession.sendCommand(this.enablePass || '', promptRegex);
      }
      
      // Disable pagination
      await this.telnetSession.sendCommand('terminal length 0', promptRegex);
    } else {
      this.sshSession = new SshSession(this.host, this.port, promptRegex);
      await this.sshSession.connect({
        username: this.username,
        password: this.password,
      });

      // Escalate to enable if needed
      const promptCheck = await this.sshSession.sendCommand('\n');
      if (promptCheck.includes('>')) {
        await this.sshSession.sendCommand('enable', /Password:/i);
        await this.sshSession.sendCommand(this.enablePass || '', promptRegex);
      }

      await this.sshSession.sendCommand('terminal length 0', promptRegex);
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
      const output = await this.execute('show clock');
      return output.includes(':') || output.includes('-');
    } catch {
      return false;
    }
  }

  async getSystemInfo(): Promise<OltSystemInfo> {
    const output = await this.execute('show version');
    const hostnameOutput = await this.execute('\n');
    
    // Parse version info
    const versionMatch = output.match(/version\s*([^\r\n]+)/i) || output.match(/OLT\s*([^\r\n]+)/i);
    const version = versionMatch ? versionMatch[1].trim() : 'VSOL OLT';
    
    // Clean hostname prompt
    const hostname = hostnameOutput.replace(/[<>#\r\n]/g, '').trim() || 'VSOL-OLT';

    return {
      hostname,
      version,
      uptime: 'N/A',
    };
  }

  async getUnconfiguredOnts(): Promise<UnconfiguredOnt[]> {
    const output = await this.execute('show onu auto-find');
    const lines = output.split(/[\r\n]+/);
    const onts: UnconfiguredOnt[] = [];

    // Parse VSOL auto-find output
    for (const line of lines) {
      const match = line.match(/\d+\s+gpon-olt\s+0\/(\d+)\s+([A-Z0-9]{12,16})/i);
      if (match) {
        onts.push({
          ponPort: `0/${match[1]}`,
          sn: match[2],
        });
      }
    }
    return onts;
  }

  async registerOnt(params: OntRegisterParams): Promise<void> {
    const lp = params.lineProfile || 'default';
    const sp = params.srvProfile || 'default';

    // Parse PON Port (e.g. 0/1 or 1)
    const parts = params.ponPort.split('/');
    const port = parts.length === 2 ? parts[1] : params.ponPort;

    // Configure ONU via GPON port interface
    await this.execute('config');
    await this.execute(`interface gpon-olt 0/${port}`);
    await this.execute(`onu add ${params.onuId} sn ${params.sn}`);
    
    // Bind profiles
    try {
      await this.execute(`onu ${params.onuId} line-profile ${lp}`);
      await this.execute(`onu ${params.onuId} srv-profile ${sp}`);
    } catch {}
    
    // Configure user vlan
    try {
      await this.execute(`onu ${params.onuId} native-vlan 1 user-vlan ${params.vlan}`);
    } catch {}

    await this.execute('exit');
    await this.execute('exit');
    await this.execute('write');
  }

  async deleteOnt(ponPort: string, onuId: number): Promise<void> {
    const parts = ponPort.split('/');
    const port = parts.length === 2 ? parts[1] : ponPort;

    await this.execute('config');
    await this.execute(`interface gpon-olt 0/${port}`);
    await this.execute(`no onu ${onuId}`);
    await this.execute('exit');
    await this.execute('exit');
    await this.execute('write');
  }

  async getOntStatus(ponPort: string, onuId: number): Promise<OntStatusInfo> {
    const parts = ponPort.split('/');
    const port = parts.length === 2 ? parts[1] : ponPort;

    const output = await this.execute(`show onu status gpon-olt 0/${port}`);
    const lines = output.split(/[\r\n]+/);
    
    let status: 'online' | 'offline' | 'los' = 'offline';
    let rxPower: number | null = null;
    let txPower: number | null = null;

    for (const line of lines) {
      const trimmed = line.trim();
      const tokens = trimmed.split(/\s+/);
      
      // Look for the specific ONU-ID (e.g. first token is ONU-ID)
      if (tokens[0] === onuId.toString() && tokens.length >= 3) {
        const state = tokens[1].toLowerCase();
        if (state.includes('online') || state.includes('up') || state.includes('work')) {
          status = 'online';
        } else if (state.includes('los') || state.includes('dying') || state.includes('down')) {
          status = 'los';
        }
        
        // Parse RX/TX power if online
        if (status === 'online' && tokens[2] && tokens[2] !== 'N/A' && tokens[2] !== '-') {
          const power = parseFloat(tokens[2]);
          if (!isNaN(power)) rxPower = power;
        }
        if (status === 'online' && tokens[3] && tokens[3] !== 'N/A' && tokens[3] !== '-') {
          const power = parseFloat(tokens[3]);
          if (!isNaN(power)) txPower = power;
        }
        break;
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
    const port = parts.length === 2 ? parts[1] : ponPort;

    await this.execute('config');
    await this.execute(`interface gpon-olt 0/${port}`);
    await this.execute(`onu reboot ${onuId}`);
    await this.execute('exit');
    await this.execute('exit');
  }
}
