import { OltClient, OltSystemInfo, UnconfiguredOnt, OntRegisterParams, OntStatusInfo } from '../types';
import { TelnetSession } from '../TelnetSession';
import { SshSession } from '../SshSession';
import { BridgeSession } from '../BridgeSession';
import { assertCommandOk, lastPortNumber } from '../cli';

const USER_MODE = />\s*$/;

/** Hostname from the prompt at the end of a command's output. */
export function vsolHostname(output: string): string {
  const lines = output.trim().split(/\r?\n/);
  const m = lines[lines.length - 1]?.match(/^([\w.-]+)(\([\w/ -]+\))?[#>]\s*$/);
  return m ? m[1] : 'VSOL-OLT';
}

/** "show onu auto-find": rows like "1  gpon-olt 0/3  GPON12345678". */
export function parseVsolAutofind(output: string): UnconfiguredOnt[] {
  const onts: UnconfiguredOnt[] = [];
  for (const line of output.split(/[\r\n]+/)) {
    const m = line.match(/\d+\s+gpon-olt\s+0\/(\d+)\s+([A-Z0-9]{12,16})\b/i);
    if (m) onts.push({ ponPort: `0/${m[1]}`, sn: m[2].toUpperCase() });
  }
  return onts;
}

/** One ONU row of "show onu status": "<id> <state> <rx dBm> <tx dBm> ...". */
export function parseVsolStatus(output: string, onuId: number): OntStatusInfo {
  let status: OntStatusInfo['status'] = 'offline';
  let rxPower: number | null = null;
  let txPower: number | null = null;
  for (const line of output.split(/[\r\n]+/)) {
    const tokens = line.trim().split(/\s+/);
    if (tokens[0] !== String(onuId) || tokens.length < 3) continue;
    const state = tokens[1].toLowerCase();
    if (state.includes('online') || state === 'up' || state.includes('work')) status = 'online';
    else if (state.includes('los') || state.includes('dying') || state === 'down') status = 'los';
    if (status === 'online') {
      const rx = parseFloat(tokens[2]);
      const tx = parseFloat(tokens[3]);
      rxPower = Number.isNaN(rx) ? null : rx;
      txPower = Number.isNaN(tx) ? null : tx;
    }
    break;
  }
  return { status, rxPower, txPower, uptime: null };
}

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
      const promptCheck = await this.bridgeSession.sendCommand('');
      if (USER_MODE.test(promptCheck)) {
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
      const promptCheck = await this.telnetSession.sendCommand('');
      if (USER_MODE.test(promptCheck)) {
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
      const promptCheck = await this.sshSession.sendCommand('');
      if (USER_MODE.test(promptCheck)) {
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
      return assertCommandOk(cmd, await this.bridgeSession.sendCommand(cmd, customPrompt));
    }
    if (this.protocol === 'telnet' && this.telnetSession) {
      return assertCommandOk(cmd, await this.telnetSession.sendCommand(cmd, customPrompt));
    } else if (this.protocol === 'ssh' && this.sshSession) {
      return assertCommandOk(cmd, await this.sshSession.sendCommand(cmd, customPrompt));
    }
    throw new Error('OLT Client not connected');
  }

  /** Runs `fn` inside "interface gpon-olt 0/N" and always leaves config mode. */
  private async inGponPort(port: string, fn: () => Promise<unknown>): Promise<void> {
    await this.execute('config');
    try {
      await this.execute(`interface gpon-olt 0/${port}`);
      try {
        await fn();
      } finally {
        await this.execute('exit').catch(() => {});
      }
    } finally {
      await this.execute('exit').catch(() => {});
    }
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
    const versionMatch = output.match(/version\s*:?\s*([^\r\n]+)/i) || output.match(/OLT\s*([^\r\n]+)/i);
    return {
      hostname: vsolHostname(output),
      version: versionMatch ? versionMatch[1].trim() : 'VSOL OLT',
      uptime: null,
    };
  }

  async getUnconfiguredOnts(): Promise<UnconfiguredOnt[]> {
    return parseVsolAutofind(await this.execute('show onu auto-find'));
  }

  async registerOnt(params: OntRegisterParams, onAdded?: () => void): Promise<void> {
    const lp = params.lineProfile || 'default';
    const sp = params.srvProfile || 'default';

    const port = lastPortNumber(params.ponPort);

    // A failed profile or VLAN step is an error: an ONU registered without
    // them gives the customer no service, and the caller (ZTP) rolls back.
    await this.inGponPort(port, async () => {
      await this.execute(`onu add ${params.onuId} sn ${params.sn}`);
      onAdded?.();
      await this.execute(`onu ${params.onuId} line-profile ${lp}`);
      await this.execute(`onu ${params.onuId} srv-profile ${sp}`);
      await this.execute(`onu ${params.onuId} native-vlan 1 user-vlan ${params.vlan}`);
    });
    await this.execute('write');
  }

  async deleteOnt(ponPort: string, onuId: number): Promise<void> {
    await this.inGponPort(lastPortNumber(ponPort), () => this.execute(`no onu ${onuId}`));
    await this.execute('write');
  }

  async getOntStatus(ponPort: string, onuId: number): Promise<OntStatusInfo> {
    return parseVsolStatus(await this.execute(`show onu status gpon-olt 0/${lastPortNumber(ponPort)}`), onuId);
  }

  async rebootOnt(ponPort: string, onuId: number): Promise<void> {
    await this.inGponPort(lastPortNumber(ponPort), () => this.execute(`onu reboot ${onuId}`));
  }
}
