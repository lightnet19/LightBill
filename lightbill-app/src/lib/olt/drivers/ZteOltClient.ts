import { OltClient, OltSystemInfo, UnconfiguredOnt, OntRegisterParams, OntStatusInfo } from '../types';
import { TelnetSession } from '../TelnetSession';
import { SshSession } from '../SshSession';
import { BridgeSession } from '../BridgeSession';
import { assertCommandOk } from '../cli';

// Prompts match any hostname: ISPs rename their OLTs ("OLT-JEMBER#"), so
// matching the factory default "ZXAN" only would hang every command.
const ANY_PROMPT = /[\w.-]+(\([\w-]+\))?[#>]\s*$/;
const EXEC_PROMPT = /[\w.-]+#\s*$/;
const CONFIG_PROMPT = /\(config\)#\s*$/;
const IF_PROMPT = /\(config-if[\w-]*\)#\s*$/;
const MNG_PROMPT = /\(gpon-onu-mng[\w-]*\)#\s*$/;
const USER_MODE = />\s*$/;

/** Hostname from the prompt at the end of a command's output. */
export function zteHostname(output: string): string {
  const lines = output.trim().split(/\r?\n/);
  const m = lines[lines.length - 1]?.match(/^([\w.-]+)(\([\w-]+\))?[#>]\s*$/);
  return m ? m[1] : 'ZTE-OLT';
}

/** "show gpon onu uncfg": rows like "gpon-onu_1/2/1:1  ZTEGC1234567  unknown". */
export function parseZteUncfg(output: string): UnconfiguredOnt[] {
  const onts: UnconfiguredOnt[] = [];
  for (const line of output.split(/[\r\n]+/)) {
    const m = line.match(/gpon-(?:onu|olt)_(\d+\/\d+\/\d+)(?::\d+)?\s+([A-Z0-9]{12,16})\b/i);
    if (m) onts.push({ ponPort: m[1], sn: m[2].toUpperCase() });
  }
  return onts;
}

/** Phase state of one ONU from "show gpon onu state". */
export function parseZtePhase(output: string, onuId: number): 'online' | 'offline' | 'los' {
  const row = output.split(/[\r\n]+/).find((l) => new RegExp(`:${onuId}\\s`).test(l));
  const text = (row ?? '').toLowerCase();
  if (/\bworking\b/.test(text)) return 'online';
  if (/\blos\b|dyinggasp|dying-gasp/.test(text)) return 'los';
  return 'offline';
}

/**
 * ONU receive/transmit power from "show pon power attenuation":
 *   up      Rx :-27.120(dbm)   Tx:2.526(dbm)    29.646(dB)
 *   down    Tx :6.590(dbm)     Rx:-22.260(dbm)  28.850(dB)
 * The ONU columns are the second value of each line. "Rx power: -21.45 (dBm)"
 * style output is accepted too.
 */
export function parseZteAttenuation(output: string): { rxPower: number | null; txPower: number | null } {
  const num = (v?: string) => (v === undefined ? null : parseFloat(v));
  const down = output.match(/^\s*down\s+Tx\s*:\s*-?[\d.]+\s*\(dbm\)\s+Rx\s*:\s*(-?[\d.]+)/im);
  const up = output.match(/^\s*up\s+Rx\s*:\s*-?[\d.]+\s*\(dbm\)\s+Tx\s*:\s*(-?[\d.]+)/im);
  if (down || up) return { rxPower: num(down?.[1]), txPower: num(up?.[1]) };
  const rx = output.match(/Rx\s+power\s*:\s*(-?[\d.]+)/i);
  const tx = output.match(/Tx\s+power\s*:\s*(-?[\d.]+)/i);
  return { rxPower: num(rx?.[1]), txPower: num(tx?.[1]) };
}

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
    const promptRegex = ANY_PROMPT;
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
      const promptCheck = await this.bridgeSession.sendCommand('');
      if (USER_MODE.test(promptCheck)) {
        await this.bridgeSession.sendCommand('enable', /Password:/i);
        await this.bridgeSession.sendCommand(this.enablePass || '', EXEC_PROMPT);
      }
      await this.bridgeSession.sendCommand('terminal length 0');
    } else if (this.protocol === 'telnet') {
      this.telnetSession = new TelnetSession(this.host, this.port, promptRegex);
      await this.telnetSession.connect({
        username: this.username,
        password: this.password,
      });
      
      // Check if we need to escalate to enable mode
      const promptCheck = await this.telnetSession.sendCommand('');
      if (USER_MODE.test(promptCheck)) {
        await this.telnetSession.sendCommand('enable', /Password:/i);
        await this.telnetSession.sendCommand(this.enablePass || '', EXEC_PROMPT);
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
      const promptCheck = await this.sshSession.sendCommand('');
      if (USER_MODE.test(promptCheck)) {
        await this.sshSession.sendCommand('enable', /Password:/i);
        await this.sshSession.sendCommand(this.enablePass || '', EXEC_PROMPT);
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
      return assertCommandOk(cmd, await this.bridgeSession.sendCommand(cmd, customPrompt));
    }
    if (this.protocol === 'telnet' && this.telnetSession) {
      return assertCommandOk(cmd, await this.telnetSession.sendCommand(cmd, customPrompt));
    } else if (this.protocol === 'ssh' && this.sshSession) {
      return assertCommandOk(cmd, await this.sshSession.sendCommand(cmd, customPrompt));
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
    const versionMatch = output.match(/Software Version:\s*([^\r\n]+)/i);
    return {
      hostname: zteHostname(output),
      version: versionMatch ? versionMatch[1].trim() : 'Unknown',
      uptime: null,
    };
  }

  async getUnconfiguredOnts(): Promise<UnconfiguredOnt[]> {
    return parseZteUncfg(await this.execute('show gpon onu uncfg'));
  }

  /** Back to exec mode from any configuration level, so the next command starts clean. */
  private async leaveConfig(): Promise<void> {
    let out = await this.execute('');
    for (let i = 0; i < 4 && !EXEC_PROMPT.test(out); i++) out = await this.execute('exit');
  }

  /** Runs configuration commands; a refused one must not leave the session in a sub-mode. */
  private async configure(fn: () => Promise<void>): Promise<void> {
    await this.execute('conf t', CONFIG_PROMPT);
    try {
      await fn();
    } catch (err) {
      await this.leaveConfig().catch(() => {});
      throw err;
    }
    await this.leaveConfig();
  }

  async registerOnt(params: OntRegisterParams, onAdded?: () => void): Promise<void> {
    await this.configure(() => this.provision(params, onAdded));
    await this.execute('write');
  }

  private async provision(params: OntRegisterParams, onAdded?: () => void): Promise<void> {
    const lp = params.lineProfile || 'default';
    const sp = params.srvProfile || 'default';
    const hasHotspot = params.enableHotspot && params.hotspotVlan;

    await this.execute(`interface gpon-olt_${params.ponPort}`, IF_PROMPT);
    await this.execute(`onu ${params.onuId} type ${params.onuType} sn ${params.sn}`, IF_PROMPT);
    onAdded?.();
    await this.execute('exit', CONFIG_PROMPT);
    
    // Register profiles
    await this.execute(`interface gpon-onu_${params.ponPort}:${params.onuId}`, IF_PROMPT);
    await this.execute(`tcont 1 profile ${lp}`, IF_PROMPT);
    await this.execute('gemport 1 tcont 1', IF_PROMPT);
    await this.execute(`gemport 1 traffic-limit upstream ${sp} downstream ${sp}`, IF_PROMPT);
    
    if (hasHotspot) {
      await this.execute('gemport 2 tcont 1', IF_PROMPT);
      await this.execute(`gemport 2 traffic-limit upstream ${sp} downstream ${sp}`, IF_PROMPT);
    }
    
    await this.execute('exit', CONFIG_PROMPT);
    
    // Bind VLAN / Service port
    await this.execute(`interface vport-gpon_${params.ponPort}:${params.onuId}`, IF_PROMPT);
    await this.execute(`service-port 1 vport 1 user-vlan ${params.vlan} vlan ${params.vlan}`, IF_PROMPT);
    
    if (hasHotspot) {
      await this.execute(`service-port 2 vport 2 user-vlan ${params.hotspotVlan} vlan ${params.hotspotVlan}`, IF_PROMPT);
    }
    
    await this.execute('exit', CONFIG_PROMPT);

    // Advanced OMCI WAN / Wifi provisioning via pon-onu-mng
    try {
      await this.execute(`pon-onu-mng gpon-onu_${params.ponPort}:${params.onuId}`, MNG_PROMPT);
      
      // 1. SSID 1 Configuration (PPPoE / Client Wifi)
      const wifiSsid = params.pppoeUser ? `Internet-${params.pppoeUser}` : `WiFi-${params.sn.slice(-6)}`;
      await this.execute(`ssid-config 1 name ${wifiSsid}`, MNG_PROMPT);

      // 2. WAN Connection 1 (PPPoE Router or Bridge)
      if (params.omciMode === 'router' && params.pppoeUser && params.pppoePass) {
        await this.execute(`wan-connection 1 ipv4 mode route pppoe`, MNG_PROMPT);
        await this.execute(`wan-connection 1 bind gemport 1`, MNG_PROMPT);
        await this.execute(`wan-connection 1 username ${params.pppoeUser} password ${params.pppoePass}`, MNG_PROMPT);
        await this.execute(`wan-connection 1 vlan-tag-mode tag vlan ${params.vlan}`, MNG_PROMPT);
      } else {
        // Bridge Mode WAN
        await this.execute(`wan-connection 1 ipv4 mode bridge`, MNG_PROMPT);
        await this.execute(`wan-connection 1 bind gemport 1`, MNG_PROMPT);
        await this.execute(`wan-connection 1 vlan-tag-mode tag vlan ${params.vlan}`, MNG_PROMPT);
      }

      // 3. SSID 2 Configuration (Hotspot Wifi - Bridge Mode)
      if (hasHotspot && params.hotspotSsid) {
        await this.execute(`ssid-config 2 name ${params.hotspotSsid}`, MNG_PROMPT);
        await this.execute(`wan-connection 2 ipv4 mode bridge`, MNG_PROMPT);
        await this.execute(`wan-connection 2 bind gemport 2`, MNG_PROMPT);
        await this.execute(`wan-connection 2 vlan-tag-mode tag vlan ${params.hotspotVlan}`, MNG_PROMPT);
      }

    } catch (omciError) {
      // Not every ONU type can be managed by the OLT; the line itself works.
      console.warn('OMCI provisioning failed or partially supported:', omciError);
    }
  }

  async deleteOnt(ponPort: string, onuId: number): Promise<void> {
    await this.configure(async () => {
      await this.execute(`interface gpon-olt_${ponPort}`, IF_PROMPT);
      await this.execute(`no onu ${onuId}`, IF_PROMPT);
    });
    await this.execute('write');
  }

  async getOntStatus(ponPort: string, onuId: number): Promise<OntStatusInfo> {
    const status = parseZtePhase(await this.execute(`show gpon onu state gpon-olt_${ponPort} ${onuId}`), onuId);
    let power: { rxPower: number | null; txPower: number | null } = { rxPower: null, txPower: null };
    if (status === 'online') {
      try {
        power = parseZteAttenuation(await this.execute(`show pon power attenuation gpon-onu_${ponPort}:${onuId}`));
      } catch {
        // Optical readings are not supported by every ONU type.
      }
    }
    return { status, ...power, uptime: null };
  }

  async rebootOnt(ponPort: string, onuId: number): Promise<void> {
    // pon-onu-mng is a configuration-mode command.
    await this.configure(async () => {
      await this.execute(`pon-onu-mng gpon-onu_${ponPort}:${onuId}`, MNG_PROMPT);
      await this.execute('reboot', MNG_PROMPT);
    });
  }
}
