import { OltClient, OltSystemInfo, UnconfiguredOnt, OntRegisterParams, OntStatusInfo } from '../types';
import { TelnetSession } from '../TelnetSession';
import { SshSession } from '../SshSession';
import { BridgeSession } from '../BridgeSession';
import { assertCommandOk, isNumberTaken, splitFrameSlotPort } from '../cli';

const USER_MODE = />\s*$/;

/** Hostname from the prompt at the end of a command's output ("MA5608T(config)#"). */
export function huaweiHostname(output: string): string {
  const lines = output.trim().split(/\r?\n/);
  const m = lines[lines.length - 1]?.match(/^([\w.-]+)(\([\w/-]+\))?[#>]\s*$/);
  return m ? m[1] : 'Huawei-OLT';
}

/**
 * "display ont autofind all". MA56xx prints one block per ONT:
 *   Number              : 1
 *   F/S/P               : 0/1/0
 *   Ont SN              : 48575443A1B2C3D4 (HWTC-A1B2C3D4)
 * A one-line table ("1  0/1/0  HWTC  48575443A1B2C3D4") is accepted too.
 */
export function parseHuaweiAutofind(output: string): UnconfiguredOnt[] {
  const onts: UnconfiguredOnt[] = [];
  let port: string | null = null;
  for (const line of output.split(/[\r\n]+/)) {
    const fsp = line.match(/^\s*F\/S\/P\s*:\s*(\d+\/\d+\/\d+)/i);
    if (fsp) { port = fsp[1]; continue; }
    const sn = line.match(/^\s*Ont\s+SN\s*:\s*([A-F0-9]{16}|[A-Z0-9]{12,16})\b/i);
    if (sn && port) { onts.push({ ponPort: port, sn: sn[1].toUpperCase() }); port = null; continue; }
    const row = line.match(/^\s*\d+\s+(\d+\/\d+\/\d+)\s+\S+\s+([A-Z0-9]{12,16})\b/i);
    if (row) onts.push({ ponPort: row[1], sn: row[2].toUpperCase() });
  }
  return onts;
}

/** "Run state : online" from "display ont info". */
export function parseHuaweiRunState(output: string): 'online' | 'offline' | 'los' {
  const m = output.match(/Run state\s*:\s*([^\r\n]+)/i);
  const state = m ? m[1].trim().toLowerCase() : '';
  if (state.includes('online')) return 'online';
  if (state.includes('los') || state.includes('lost') || state.includes('dying-gasp')) return 'los';
  return 'offline';
}

/** "Rx optical power(dBm) : -18.24" from "display ont optical-info". */
export function parseHuaweiOptical(output: string): { rxPower: number | null; txPower: number | null } {
  const rx = output.match(/Rx\s+optical\s+power\s*(?:\(dBm\))?\s*:\s*(-?[\d.]+)/i);
  const tx = output.match(/Tx\s+optical\s+power\s*(?:\(dBm\))?\s*:\s*(-?[\d.]+)/i);
  return { rxPower: rx ? parseFloat(rx[1]) : null, txPower: tx ? parseFloat(tx[1]) : null };
}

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
      const promptCheck = await this.bridgeSession.sendCommand('');
      if (USER_MODE.test(promptCheck)) {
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
      const promptCheck = await this.telnetSession.sendCommand('');
      if (USER_MODE.test(promptCheck)) {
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
      const promptCheck = await this.sshSession.sendCommand('');
      if (USER_MODE.test(promptCheck)) {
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
      return assertCommandOk(cmd, await this.bridgeSession.sendCommand(cmd, customPrompt));
    }
    if (this.protocol === 'telnet' && this.telnetSession) {
      return assertCommandOk(cmd, await this.telnetSession.sendCommand(cmd, customPrompt));
    } else if (this.protocol === 'ssh' && this.sshSession) {
      return assertCommandOk(cmd, await this.sshSession.sendCommand(cmd, customPrompt));
    }
    throw new Error('OLT Client not connected');
  }

  /** Runs `fn` inside "interface gpon F/S" and always returns to config mode. */
  private async inGponInterface(frame: string, slot: string, fn: () => Promise<unknown>): Promise<void> {
    await this.execute(`interface gpon ${frame}/${slot}`);
    try {
      await fn();
    } finally {
      await this.execute('quit').catch(() => {});
    }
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
    const versionMatch = output.match(/(PRODUCT VERSION|Product Version|VERSION)\s*:\s*([^\r\n]+)/i);
    return {
      hostname: huaweiHostname(output),
      version: versionMatch ? versionMatch[2].trim() : 'MA5600 Series',
      uptime: null,
    };
  }

  async getUnconfiguredOnts(): Promise<UnconfiguredOnt[]> {
    return parseHuaweiAutofind(await this.execute('display ont autofind all'));
  }

  async registerOnt(params: OntRegisterParams, onAdded?: () => void): Promise<void> {
    const lp = params.lineProfile || 'default';
    const sp = params.srvProfile || 'default';

    const { frame, slot, port } = splitFrameSlotPort(params.ponPort);

    await this.inGponInterface(frame, slot, () => this.execute(
      `ont add ${port} ${params.onuId} sn-auth ${params.sn} omci ont-lineprofile-id ${lp} ont-srvprofile-id ${sp}`,
    ).then(() => onAdded?.()));

    // Configure service port for VLAN
    // service-port vlan {vlan} gpon {f/s/p} ont {onuId} gemport 1 rx-ctag {vlan} tx-ctag {vlan}
    // The index is a random free one: draw again when it is in use.
    for (let attempt = 1; ; attempt++) {
      const index = Math.floor(Math.random() * 10000) + 1000;
      try {
        await this.execute(
          `service-port ${index} vlan ${params.vlan} gpon ${frame}/${slot}/${port} ont ${params.onuId} gemport 1 rx-ctag ${params.vlan} tx-ctag ${params.vlan}`
        );
        break;
      } catch (err) {
        if (attempt >= 5 || !isNumberTaken(err)) throw err;
      }
    }

    await this.execute('save');
  }

  async deleteOnt(ponPort: string, onuId: number): Promise<void> {
    const { frame, slot, port } = splitFrameSlotPort(ponPort);

    // Try to delete service-port first (needs to be searched or just deleted by ONT references)
    // Huawei OLT allows deleting service-port by ONT info:
    try {
      await this.execute(`undo service-port gpon ${frame}/${slot}/${port} ont ${onuId}`);
    } catch {
      // Ignore if no service port exists
    }

    // Enter GPON interface
    await this.inGponInterface(frame, slot, () => this.execute(`ont delete ${port} ${onuId}`));
    await this.execute('save');
  }

  async getOntStatus(ponPort: string, onuId: number): Promise<OntStatusInfo> {
    const { frame, slot, port } = splitFrameSlotPort(ponPort);

    const status = parseHuaweiRunState(await this.execute(`display ont info ${frame}/${slot} ${port} ${onuId}`));
    let power: { rxPower: number | null; txPower: number | null } = { rxPower: null, txPower: null };
    if (status === 'online') {
      try {
        power = parseHuaweiOptical(await this.execute(`display ont optical-info ${frame}/${slot} ${port} ${onuId}`));
      } catch {
        // Optical readings are not supported by every ONT.
      }
    }
    return { status, ...power, uptime: null };
  }

  async rebootOnt(ponPort: string, onuId: number): Promise<void> {
    const { frame, slot, port } = splitFrameSlotPort(ponPort);

    await this.inGponInterface(frame, slot, () => this.execute(`ont reset ${port} ${onuId}`));
  }
}
