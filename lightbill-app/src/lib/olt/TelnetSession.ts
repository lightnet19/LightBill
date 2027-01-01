import { Telnet } from 'telnet-client';
import { assertCliSafe } from './validate';

export class TelnetSession {
  private connection: Telnet;
  private host: string;
  private port: number;
  private shellPrompt: string | RegExp;

  constructor(host: string, port = 23, shellPrompt: string | RegExp = /#|>$/) {
    this.host = host;
    this.port = port;
    this.shellPrompt = shellPrompt;
    this.connection = new Telnet();
  }

  async connect(loginParams: { 
    username?: string; 
    password?: string; 
    loginPrompt?: string | RegExp; 
    passwordPrompt?: string | RegExp; 
  } = {}): Promise<void> {
    const params = {
      host: this.host,
      port: this.port,
      shellPrompt: this.shellPrompt,
      timeout: 10000,
      username: loginParams.username,
      password: loginParams.password,
      loginPrompt: loginParams.loginPrompt || /username:|login:|user:/i,
      passwordPrompt: loginParams.passwordPrompt || /password:/i,
      sendONMSnew: false
    };

    await this.connection.connect(params);
  }

  /**
   * `send` of telnet-client returns after a fixed time unless `waitFor` is
   * given: a slow answer came back cut off, and an error in the missing part
   * went unnoticed. Wait for the prompt, and fail when it does not come.
   */
  async sendCommand(cmd: string, customPrompt?: string | RegExp, timeoutMs = 30000): Promise<string> {
    assertCliSafe(cmd);
    const prompt = new RegExp(customPrompt || this.shellPrompt);
    const response = String(await this.connection.send(cmd, { waitFor: prompt, sendTimeout: timeoutMs }));
    if (!prompt.test(response)) throw new Error(`Command execution timeout: ${cmd}`);
    return response;
  }

  async disconnect(): Promise<void> {
    try {
      await this.connection.end();
    } catch {
      // ignore
    }
  }
}
