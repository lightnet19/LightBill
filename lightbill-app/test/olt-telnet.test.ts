/**
 * Telnet to an OLT that takes a while to answer: the echo of the command comes
 * at once, the result later. The session has to wait for the prompt, or a
 * command the OLT rejects is taken for a success.
 */
import net from 'net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TelnetSession } from '@/lib/olt/TelnetSession';
import { assertCommandOk } from '@/lib/olt/cli';

const PROMPT = /[\w.-]+(\([\w-]+\))?[#>]\s*$/;
const DELAY = 3000;
let server: net.Server;
let port: number;
const sockets: net.Socket[] = [];

beforeAll(async () => {
  server = net.createServer((s) => {
    sockets.push(s);
    let step = 0;
    let buf = '';
    s.on('error', () => {});
    s.write('Username:');
    s.on('data', (d) => {
      buf += d.toString();
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (step === 0) { step = 1; s.write('Password:'); }
        else if (step === 1) { step = 2; s.write('\r\nOLT-JEMBER#'); }
        else {
          s.write(`${line}\r\n`);
          if (line === 'hang') continue;
          setTimeout(() => s.write(`${line === 'bad' ? '%Error 20202: invalid ONU\r\n' : ''}OLT-JEMBER#`), DELAY);
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as net.AddressInfo).port;
});

afterAll(() => { sockets.forEach((s) => s.destroy()); server.close(); });

async function open() {
  const session = new TelnetSession('127.0.0.1', port, PROMPT);
  await session.connect({ username: 'admin', password: 'x' });
  return session;
}

describe('Telnet session with a slow OLT', () => {
  it('waits for the prompt and sees the error that comes late', async () => {
    const session = await open();
    const output = await session.sendCommand('bad');
    expect(output).toContain('%Error 20202');
    expect(() => assertCommandOk('bad', output)).toThrow('OLT menolak perintah');
    // Nothing of the first answer is left over for the next command.
    expect(await session.sendCommand('ok')).not.toContain('%Error');
    await session.disconnect();
  }, 20000);

  it('fails, not succeeds, when the prompt never comes', async () => {
    const session = await open();
    await expect(session.sendCommand('hang', undefined, 1500)).rejects.toThrow('timeout');
    await session.disconnect();
  }, 20000);
});
