import { Telnet } from 'telnet-client';
import { assertCliSafe } from './validate';

export class TelnetSession {
  private connection: any;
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

  async sendCommand(cmd: string, customPrompt?: string | RegExp): Promise<string> {
    assertCliSafe(cmd);
    const prompt = customPrompt || this.shellPrompt;
    const response = await this.connection.send(cmd, {
      shellPrompt: prompt,
      timeout: 10000
    });
    return response;
  }

  async disconnect(): Promise<void> {
    try {
      await this.connection.end();
    } catch (err) {
      // ignore
    }
  }
}
