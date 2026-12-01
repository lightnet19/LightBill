import { OltClient, OltSystemInfo, UnconfiguredOnt, OntRegisterParams, OntStatusInfo } from '../types';
import { TelnetSession } from '../TelnetSession';
import { SshSession } from '../SshSession';
import { BridgeSession } from '../BridgeSession';

export class ZteOltClient implements OltClient {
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
    const promptRegex = /ZXAN#|ZXAN\(config\)#|ZXAN>/;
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
      const promptCheck = await this.bridgeSession.sendCommand('show prompt');
      if (promptCheck.includes('ZXAN>')) {
        await this.bridgeSession.sendCommand('enable', /Password:/i);
        await this.bridgeSession.sendCommand(this.enablePass || '', /ZXAN#/);
      }
      await this.bridgeSession.sendCommand('terminal length 0');
    } else if (this.protocol === 'telnet') {
      this.telnetSession = new TelnetSession(this.host, this.port, promptRegex);
      await this.telnetSession.connect({
        username: this.username,
        password: this.password,
      });
      
      // Check if we need to escalate to enable mode
      const promptCheck = await this.telnetSession.sendCommand('show prompt');
      if (promptCheck.includes('ZXAN>')) {
        await this.telnetSession.sendCommand('enable', /Password:/i);
        await this.telnetSession.sendCommand(this.enablePass || '', /ZXAN#/);
      }
      
      // Disable paging
      await this.telnetSession.sendCommand('terminal length 0');
    } else {
      this.sshSession = new SshSession(this.host, this.port, promptRegex);
      await this.sshSession.connect({
        username: this.username,
        password: this.password,
      });

      // Escalate to enable mode if needed
      const promptCheck = await this.sshSession.sendCommand('show prompt');
      if (promptCheck.includes('ZXAN>')) {
        await this.sshSession.sendCommand('enable', /Password:/i);
        await this.sshSession.sendCommand(this.enablePass || '', /ZXAN#/);
      }

      await this.sshSession.sendCommand('terminal length 0');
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
      return output.includes(':');
    } catch {
      return false;
    }
  }

  async getSystemInfo(): Promise<OltSystemInfo> {
    const output = await this.execute('show version');
    const hostnameOutput = await this.execute('show prompt');
    
    // Parse version info
    const versionMatch = output.match(/Software Version:\s*([^\r\n]+)/i);
    const version = versionMatch ? versionMatch[1].trim() : 'Unknown';
    
    // Clean hostname prompt
    const hostname = hostnameOutput.replace(/[<>#\r\n]/g, '').trim() || 'ZTE-OLT';

    return {
      hostname,
      version,
      uptime: 'N/A (ZTE CLI doesn\'t provide simple uptime command)',
    };
  }

  async getUnconfiguredOnts(): Promise<UnconfiguredOnt[]> {
    const output = await this.execute('show gpon onu uncfg');
    const lines = output.split(/[\r\n]+/);
    const onts: UnconfiguredOnt[] = [];

    // Table parser for ZTE "show gpon onu uncfg"
    // e.g., gpon-olt_1/2/1:1   ZTEGC1234567   sn-bind
    for (const line of lines) {
      const match = line.match(/gpon-olt_(\d+\/\d+\/\d+):(\d+)\s+([A-Z0-9]{12})/i);
      if (match) {
        onts.push({
          ponPort: match[1],
          sn: match[3],
        });
      }
    }
    return onts;
  }

  async registerOnt(params: OntRegisterParams): Promise<void> {
    const lp = params.lineProfile || 'default';
    const sp = params.srvProfile || 'default';
    const hasHotspot = params.enableHotspot && params.hotspotVlan;

    await this.execute('conf t', /ZXAN\(config\)#/);
    await this.execute(`interface gpon-olt_${params.ponPort}`, /ZXAN\(config-if\)#/);
    await this.execute(`onu ${params.onuId} type ${params.onuType} sn ${params.sn}`, /ZXAN\(config-if\)#/);
    await this.execute('exit', /ZXAN\(config\)#/);
    
    // Register profiles
    await this.execute(`interface gpon-onu_${params.ponPort}:${params.onuId}`, /ZXAN\(config-if\)#/);
    await this.execute(`tcont 1 profile ${lp}`, /ZXAN\(config-if\)#/);
    await this.execute('gemport 1 tcont 1', /ZXAN\(config-if\)#/);
    await this.execute(`gemport 1 traffic-limit upstream ${sp} downstream ${sp}`, /ZXAN\(config-if\)#/);
    
    if (hasHotspot) {
      await this.execute('gemport 2 tcont 1', /ZXAN\(config-if\)#/);
      await this.execute(`gemport 2 traffic-limit upstream ${sp} downstream ${sp}`, /ZXAN\(config-if\)#/);
    }
    
    await this.execute('exit', /ZXAN\(config\)#/);
    
    // Bind VLAN / Service port
    await this.execute(`interface vport-gpon_${params.ponPort}:${params.onuId}`, /ZXAN\(config-if\)#/);
    await this.execute(`service-port 1 vport 1 user-vlan ${params.vlan} vlan ${params.vlan}`, /ZXAN\(config-if\)#/);
    
    if (hasHotspot) {
      await this.execute(`service-port 2 vport 2 user-vlan ${params.hotspotVlan} vlan ${params.hotspotVlan}`, /ZXAN\(config-if\)#/);
    }
    
    await this.execute('exit', /ZXAN\(config\)#/);

    // Advanced OMCI WAN / Wifi provisioning via pon-onu-mng
    try {
      await this.execute(`pon-onu-mng gpon-onu_${params.ponPort}:${params.onuId}`, /ZXAN\(gpon-onu-mng\)#/);
      
      // 1. SSID 1 Configuration (PPPoE / Client Wifi)
      const wifiSsid = params.pppoeUser ? `Internet-${params.pppoeUser}` : `WiFi-${params.sn.slice(-6)}`;
      await this.execute(`ssid-config 1 name ${wifiSsid}`, /ZXAN\(gpon-onu-mng\)#/);

      // 2. WAN Connection 1 (PPPoE Router or Bridge)
      if (params.omciMode === 'router' && params.pppoeUser && params.pppoePass) {
        await this.execute(`wan-connection 1 ipv4 mode route pppoe`, /ZXAN\(gpon-onu-mng\)#/);
        await this.execute(`wan-connection 1 bind gemport 1`, /ZXAN\(gpon-onu-mng\)#/);
        await this.execute(`wan-connection 1 username ${params.pppoeUser} password ${params.pppoePass}`, /ZXAN\(gpon-onu-mng\)#/);
        await this.execute(`wan-connection 1 vlan-tag-mode tag vlan ${params.vlan}`, /ZXAN\(gpon-onu-mng\)#/);
      } else {
        // Bridge Mode WAN
        await this.execute(`wan-connection 1 ipv4 mode bridge`, /ZXAN\(gpon-onu-mng\)#/);
        await this.execute(`wan-connection 1 bind gemport 1`, /ZXAN\(gpon-onu-mng\)#/);
        await this.execute(`wan-connection 1 vlan-tag-mode tag vlan ${params.vlan}`, /ZXAN\(gpon-onu-mng\)#/);
      }

      // 3. SSID 2 Configuration (Hotspot Wifi - Bridge Mode)
      if (hasHotspot && params.hotspotSsid) {
        await this.execute(`ssid-config 2 name ${params.hotspotSsid}`, /ZXAN\(gpon-onu-mng\)#/);
        await this.execute(`wan-connection 2 ipv4 mode bridge`, /ZXAN\(gpon-onu-mng\)#/);
        await this.execute(`wan-connection 2 bind gemport 2`, /ZXAN\(gpon-onu-mng\)#/);
        await this.execute(`wan-connection 2 vlan-tag-mode tag vlan ${params.hotspotVlan}`, /ZXAN\(gpon-onu-mng\)#/);
      }

      await this.execute('exit', /ZXAN\(config\)#/);
    } catch (omciError) {
      console.warn('OMCI provisioning failed or partially supported:', omciError);
      // Ensure we exit pon-onu-mng if we are stuck there
      try {
        await this.execute('exit', /ZXAN\(config\)#/);
      } catch {}
    }

    await this.execute('exit', /ZXAN#/);
    await this.execute('write');
  }

  async deleteOnt(ponPort: string, onuId: number): Promise<void> {
    await this.execute('conf t', /ZXAN\(config\)#/);
    await this.execute(`interface gpon-olt_${ponPort}`, /ZXAN\(config-if\)#/);
    await this.execute(`no onu ${onuId}`, /ZXAN\(config-if\)#/);
    await this.execute('exit', /ZXAN\(config\)#/);
    await this.execute('exit', /ZXAN#/);
    await this.execute('write');
  }

  async getOntStatus(ponPort: string, onuId: number): Promise<OntStatusInfo> {
    // 1. Get connection status
    const stateOutput = await this.execute(`show gpon onu state gpon-olt_${ponPort} ${onuId}`);
    let status: 'online' | 'offline' | 'los' = 'offline';
    
    if (stateOutput.toLowerCase().includes('working') || stateOutput.toLowerCase().includes('up')) {
      status = 'online';
    } else if (stateOutput.toLowerCase().includes('los') || stateOutput.toLowerCase().includes('dyinggasp')) {
      status = 'los';
    }

    // 2. Get RX/TX power attenuation
    let rxPower: number | null = null;
    let txPower: number | null = null;

    if (status === 'online') {
      try {
        const powerOutput = await this.execute(`show pon power attenuation gpon-onu_${ponPort}:${onuId}`);
        // Regex to parse attenuation output e.g.
        // Rx power: -21.45 (dBm)   Tx power: 1.50 (dBm)
        const rxMatch = powerOutput.match(/Rx\s+power:\s*(-?[\d.]+)\s*\(dBm\)/i);
        const txMatch = powerOutput.match(/Tx\s+power:\s*(-?[\d.]+)\s*\(dBm\)/i);
        
        if (rxMatch) rxPower = parseFloat(rxMatch[1]);
        if (txMatch) txPower = parseFloat(txMatch[1]);
      } catch {
        // Optical command failed or not supported on this ONU type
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
    // Escalate management config
    await this.execute(`pon-onu-mng gpon-onu_${ponPort}:${onuId}`, /ZXAN\(gpon-onu-mng\)#/);
    await this.execute('reboot', /ZXAN\(gpon-onu-mng\)#/);
    await this.execute('exit', /ZXAN#/);
  }
}
