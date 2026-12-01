import { assertCliSafe } from './validate';
import { Client, type ClientChannel } from 'ssh2';

export class SshSession {
  private client: Client;
  private host: string;
  private port: number;
  private shellPrompt: RegExp;
  private stream: ClientChannel | null = null;
  private buffer: string = '';
  private currentResolver: ((value: string) => void) | null = null;
  private currentPrompt: RegExp | null = null;
  private rejectTimeout: NodeJS.Timeout | null = null;

  constructor(host: string, port = 22, shellPrompt: RegExp = /#|>$/) {
    this.host = host;
    this.port = port;
    this.shellPrompt = shellPrompt;
    this.client = new Client();
  }

  connect(auth: { username: string; password?: string; privateKey?: string }): Promise<void> {
    return new Promise((resolve, reject) => {
      this.client
        .on('ready', () => {
          this.client.shell((err, stream) => {
            if (err) {
              this.client.end();
              return reject(err);
            }
            this.stream = stream;
            
            // Set up stream listeners
            stream.on('data', (data: Buffer) => {
              const str = data.toString('utf-8');
              this.buffer += str;
              
              const activePrompt = this.currentPrompt || this.shellPrompt;
              if (activePrompt.test(this.buffer)) {
                if (this.currentResolver) {
                  if (this.rejectTimeout) {
                    clearTimeout(this.rejectTimeout);
                    this.rejectTimeout = null;
                  }
                  const out = this.buffer;
                  this.buffer = '';
                  const resolveFn = this.currentResolver;
                  this.currentResolver = null;
                  this.currentPrompt = null;
                  resolveFn(out);
                }
              }
            });

            stream.on('close', () => {
              this.disconnect();
            });

            // Wait a moment for initial prompt to populate
            setTimeout(() => {
              this.buffer = ''; // clear login banner/prompt
              resolve();
            }, 1500);
          });
        })
        .on('error', (err) => {
          reject(err);
        })
        .connect({
          host: this.host,
          port: this.port,
          username: auth.username,
          password: auth.password,
          privateKey: auth.privateKey,
          readyTimeout: 10000,
        });
    });
  }

  sendCommand(cmd: string, customPrompt?: RegExp, timeoutMs: number = 10000): Promise<string> {
    assertCliSafe(cmd);
    return new Promise((resolve, reject) => {
      if (!this.stream) {
        return reject(new Error('SSH Session not connected'));
      }
      
      this.currentResolver = resolve;
      this.currentPrompt = customPrompt || this.shellPrompt;
      this.buffer = '';
      
      this.rejectTimeout = setTimeout(() => {
        this.currentResolver = null;
        this.currentPrompt = null;
        this.rejectTimeout = null;
        reject(new Error(`Command execution timeout: ${cmd}`));
      }, timeoutMs);

      this.stream.write(cmd + '\n');
    });
  }

  async disconnect(): Promise<void> {
    if (this.stream) {
      this.stream.end();
      this.stream = null;
    }
    this.client.end();
  }
}
