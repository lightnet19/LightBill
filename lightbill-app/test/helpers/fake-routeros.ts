/**
 * A small RouterOS API server (binary protocol, port 8728 style) for tests.
 *
 * Implements what the clients use: login (post-6.43 style), print with
 * ?queries, add, set, remove and interface monitor-traffic, with .tag echo.
 * Like a real router it rejects attribute words without the leading "="
 * and unknown commands with !trap.
 */
import net from 'net';

export type RosRecord = Record<string, string>;

function encodeLength(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  if (len < 0x4000) return Buffer.from([(len >> 8) | 0x80, len & 0xff]);
  if (len < 0x200000) return Buffer.from([(len >> 16) | 0xc0, (len >> 8) & 0xff, len & 0xff]);
  if (len < 0x10000000) return Buffer.from([(len >> 24) | 0xe0, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff]);
  return Buffer.from([0xf0, (len >> 24) & 0xff, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff]);
}

function encodeSentence(words: string[]): Buffer {
  const parts: Buffer[] = [];
  for (const w of words) {
    const b = Buffer.from(w, 'utf8');
    parts.push(encodeLength(b.length), b);
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

/** Splits a buffer into complete sentences; returns them and the rest. */
function decodeSentences(buf: Buffer): { sentences: string[][]; rest: Buffer } {
  const sentences: string[][] = [];
  let pos = 0;
  let words: string[] = [];
  let start = 0;
  while (pos < buf.length) {
    const c = buf[pos];
    let len: number; let n: number;
    if ((c & 0x80) === 0) { len = c; n = 1; }
    else if ((c & 0xc0) === 0x80) { len = ((c & 0x3f) << 8) | buf[pos + 1]; n = 2; }
    else if ((c & 0xe0) === 0xc0) { len = ((c & 0x1f) << 16) | (buf[pos + 1] << 8) | buf[pos + 2]; n = 3; }
    else if ((c & 0xf0) === 0xe0) { len = ((c & 0x0f) << 24) | (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3]; n = 4; }
    else { len = buf.readUInt32BE(pos + 1); n = 5; }
    if (pos + n + len > buf.length) break;
    pos += n;
    if (len === 0) { sentences.push(words); words = []; start = pos; continue; }
    words.push(buf.subarray(pos, pos + len).toString('utf8'));
    pos += len;
  }
  return { sentences, rest: buf.subarray(start) };
}

export interface FakeRouterOS {
  port: number;
  menus: Map<string, RosRecord[]>;
  commands: string[][];
  traffic: Record<string, { rx: number; tx: number }>;
  close(): Promise<void>;
}

export async function startFakeRouterOS(opts: { user?: string; password?: string; empty?: boolean; dieOn?: string } = {}): Promise<FakeRouterOS> {
  const user = opts.user ?? 'admin';
  const password = opts.password ?? 'secret';
  const menus = new Map<string, RosRecord[]>();
  const commands: string[][] = [];
  const traffic: Record<string, { rx: number; tx: number }> = {};
  let nextId = 1;

  const menu = (path: string) => {
    if (!menus.has(path)) menus.set(path, []);
    return menus.get(path)!;
  };

  function handle(words: string[]): string[][] {
    commands.push(words);
    const [cmd, ...rest] = words;
    const attrs: RosRecord = {};
    const queries: [string, string][] = [];
    let tag: string | undefined;
    for (const w of rest) {
      if (w.startsWith('.tag=')) tag = w.slice(5);
      else if (w.startsWith('=')) { const i = w.indexOf('=', 1); attrs[w.slice(1, i)] = w.slice(i + 1); }
      else if (w.startsWith('?')) { const i = w.indexOf('='); queries.push(i > 0 ? [w.slice(1, i), w.slice(i + 1)] : [w.slice(1), '']); }
      else return [['!trap', `=message=unknown parameter ${w}`, ...(tag ? [`.tag=${tag}`] : [])], ['!done', ...(tag ? [`.tag=${tag}`] : [])]];
    }
    const t = tag ? [`.tag=${tag}`] : [];
    const done = (...extra: string[]) => ['!done', ...extra, ...t];
    const trap = (msg: string) => [['!trap', `=message=${msg}`, ...t], done()];

    if (cmd === '/login') {
      if (attrs.name === undefined) return [done()];
      return attrs.name === user && attrs.password === password ? [done()] : trap('invalid user name or password (6)');
    }
    if (cmd === '/interface/monitor-traffic') {
      const s = traffic[attrs.interface];
      if (!s) return trap('no such item');
      return [['!re', `=name=${attrs.interface}`, `=rx-bits-per-second=${s.rx}`, `=tx-bits-per-second=${s.tx}`, ...t], done()];
    }
    const m = cmd.match(/^(\/.+)\/(print|add|set|remove)$/);
    if (!m) return trap('no such command');
    const [, path, op] = m;
    const items = menu(path);
    if (op === 'print') {
      const rows = items.filter((r) => queries.every(([k, v]) => (r[k] ?? '') === v));
      if (opts.empty && rows.length === 0) return [['!empty', ...t], done()]; // RouterOS 7.18+
      return [...rows.map((r) => ['!re', ...Object.entries(r).map(([k, v]) => `=${k}=${v}`), ...t]), done()];
    }
    if (op === 'add') {
      if (path === '/ppp/secret' && items.some((r) => r.name === attrs.name)) return trap('failure: secret with the same name already exists');
      const id = `*${(nextId++).toString(16).toUpperCase()}`;
      items.push({ '.id': id, ...attrs });
      return [done(`=ret=${id}`)];
    }
    const idx = items.findIndex((r) => r['.id'] === attrs['.id']);
    if (idx < 0) return trap('no such item');
    if (op === 'set') { const { '.id': _id, ...fields } = attrs; Object.assign(items[idx], fields); return [done()]; }
    items.splice(idx, 1);
    return [done()];
  }

  const sockets = new Set<net.Socket>();
  const server = net.createServer((sock) => {
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
    let buf = Buffer.alloc(0);
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const { sentences, rest } = decodeSentences(buf);
      buf = Buffer.from(rest);
      for (const s of sentences) {
        if (s.length === 0) continue;
        if (opts.dieOn && s[0] === opts.dieOn) { sock.end(); return; }
        for (const reply of handle(s)) sock.write(encodeSentence(reply));
      }
    });
    sock.on('error', () => {});
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  return {
    port, menus, commands, traffic,
    close: () => new Promise((resolve) => {
      for (const s of sockets) s.destroy();
      server.close(() => resolve());
    }),
  };
}
