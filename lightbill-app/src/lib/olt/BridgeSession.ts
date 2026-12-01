import { assertCliSafe } from './validate';
export class BridgeSession {
  private agentUrl: string;
  private agentToken: string;
  private host: string;
  private port: number;
  private protocol: 'telnet' | 'ssh';
  private shellPrompt?: string | RegExp;

  constructor(
    agentUrl: string,
    agentToken: string,
    host: string,
    port: number,
    protocol: 'telnet' | 'ssh',
    shellPrompt?: string | RegExp
  ) {
    this.agentUrl = agentUrl.replace(/\/$/, ''); // Remove trailing slash
    this.agentToken = agentToken;
    this.host = host;
    this.port = port;
    this.protocol = protocol;
    this.shellPrompt = shellPrompt;
  }

  async connect(loginParams: { username?: string; password?: string } = {}): Promise<void> {
    // Ping/test agent connectivity and establish remote session
    const response = await fetch(`${this.agentUrl}/api/olt-proxy/connect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.agentToken}`
      },
      body: JSON.stringify({
        host: this.host,
        port: this.port,
        protocol: this.protocol,
        username: loginParams.username,
        password: loginParams.password,
        shellPrompt: this.shellPrompt ? this.shellPrompt.toString() : undefined
      }),
      signal: AbortSignal.timeout(15000) // 15 seconds timeout
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Failed to connect via Bridge Agent: ${response.status} - ${errText}`);
    }

    const result = await response.json();
    if (!result.success) {
      throw new Error(`Bridge Agent connection error: ${result.error || 'Unknown error'}`);
    }
  }

  async sendCommand(cmd: string, customPrompt?: string | RegExp): Promise<string> {
    assertCliSafe(cmd);
    const response = await fetch(`${this.agentUrl}/api/olt-proxy/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.agentToken}`
      },
      body: JSON.stringify({
        host: this.host,
        port: this.port,
        protocol: this.protocol,
        command: cmd,
        customPrompt: customPrompt ? customPrompt.toString() : undefined
      }),
      signal: AbortSignal.timeout(30000) // 30 seconds command timeout
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Bridge Agent command failed: ${response.status} - ${errText}`);
    }

    const result = await response.json();
    if (!result.success) {
      throw new Error(`Bridge Agent execution error: ${result.error || 'Unknown error'}`);
    }

    return result.output;
  }

  async disconnect(): Promise<void> {
    try {
      await fetch(`${this.agentUrl}/api/olt-proxy/disconnect`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.agentToken}`
        },
        body: JSON.stringify({
          host: this.host,
          port: this.port,
          protocol: this.protocol
        }),
        signal: AbortSignal.timeout(5000)
      });
    } catch (e) {
      // Ignore disconnect errors
    }
  }
}
