const express = require('express');
const crypto = require('crypto');
const { Telnet } = require('telnet-client');
const { Client } = require('ssh2');

const app = express();
app.use(express.json({ limit: '32kb' }));

const PORT = process.env.PORT || 9090;
// Listen on localhost by default; expose through a VPN or TLS reverse proxy.
const HOST = process.env.HOST || '127.0.0.1';
const AGENT_TOKEN = process.env.AGENT_TOKEN || '';
// OLT management addresses this agent may connect to (comma-separated).
const OLT_ALLOWED_HOSTS = (process.env.OLT_ALLOWED_HOSTS || '').split(',').map((h) => h.trim()).filter(Boolean);
const MAX_SESSIONS = Number(process.env.MAX_SESSIONS || 20);

if (AGENT_TOKEN.length < 32) {
  console.error('[Bridge Agent] AGENT_TOKEN must be set to a random value of at least 32 characters.');
  process.exit(1);
}
if (OLT_ALLOWED_HOSTS.length === 0) {
  console.error('[Bridge Agent] OLT_ALLOWED_HOSTS must list the OLT addresses this agent may reach.');
  process.exit(1);
}

/** Accept "/pattern/flags" or a bare pattern; refuse long or ReDoS-prone ones. */
function parsePrompt(value, fallback) {
  if (typeof value !== 'string' || value === '') return fallback;
  if (value.length > 100) throw new Error('Prompt pattern too long');
  const m = value.match(/^\/(.*)\/([gimsuy]*)$/);
  const source = m ? m[1] : value;
  const flags = m ? m[2].replace(/[gy]/g, '') : '';
  // Nested quantifiers such as (a+)+ or (.*)* can take exponential time.
  if (/\([^)]*[+*][^)]*\)[+*{]/.test(source)) throw new Error('Prompt pattern not allowed');
  return new RegExp(source, flags);
}

function assertSafeCommand(cmd) {
  if (typeof cmd !== 'string' || cmd.length > 512 || /[\x00-\x1F\x7F]/.test(cmd)) {
    throw new Error('Command rejected: control characters or too long');
  }
}

// Logger helper
function log(msg, ...args) {
  console.log(`[Bridge Agent] [${new Date().toISOString()}] ${msg}`, ...args);
}

// In-memory session store
// Key: `${host}:${port}:${protocol}`
// Value: { type: 'telnet'|'ssh', connection, lastUsed: Date }
const sessions = new Map();

// Authentication middleware
function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, error: 'Unauthorized: Missing or invalid token format' });
  }
  const token = Buffer.from(authHeader.substring(7));
  const expected = Buffer.from(AGENT_TOKEN);
  if (token.length !== expected.length || !crypto.timingSafeEqual(token, expected)) {
    return res.status(403).json({ success: false, error: 'Forbidden: Invalid agent token' });
  }
  next();
}

app.use(authMiddleware);

// Connect endpoint
app.post('/api/olt-proxy/connect', async (req, res) => {
  const { host, port, protocol, username, password, shellPrompt } = req.body;
  if (!host || !port || !protocol) {
    return res.status(400).json({ success: false, error: 'Missing required parameters: host, port, protocol' });
  }

  if (!OLT_ALLOWED_HOSTS.includes(String(host))) {
    return res.status(403).json({ success: false, error: 'Host is not in OLT_ALLOWED_HOSTS' });
  }
  const portNum = parseInt(port, 10);
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    return res.status(400).json({ success: false, error: 'Invalid port' });
  }

  const sessionKey = `${host}:${portNum}:${protocol}`;
  if (!sessions.has(sessionKey) && sessions.size >= MAX_SESSIONS) {
    return res.status(429).json({ success: false, error: 'Too many open sessions' });
  }
  log(`Connecting to ${sessionKey}...`);

  // Disconnect existing session if any
  if (sessions.has(sessionKey)) {
    log(`Closing existing active session for ${sessionKey}`);
    try {
      const existing = sessions.get(sessionKey);
      if (existing.type === 'telnet') {
        await existing.connection.end();
      } else {
        existing.connection.end();
      }
    } catch {}
    sessions.delete(sessionKey);
  }

  try {
    const promptRegex = parsePrompt(shellPrompt, /#|>$/);

    if (protocol === 'telnet') {
      const connection = new Telnet();
      const params = {
        host,
        port: parseInt(port),
        shellPrompt: promptRegex,
        timeout: 10000,
        username,
        password,
        loginPrompt: /username:|login:|user:/i,
        passwordPrompt: /password:/i,
        sendONMSnew: false
      };
      await connection.connect(params);
      sessions.set(sessionKey, {
        type: 'telnet',
        connection,
        shellPrompt: promptRegex,
        lastUsed: new Date()
      });
      log(`Telnet connection successful to ${sessionKey}`);
      return res.json({ success: true, message: 'Connected successfully via Telnet' });
    } else if (protocol === 'ssh') {
      const client = new Client();
      let stream = null;
      let buffer = '';
      let currentResolver = null;
      let currentPrompt = null;
      let rejectTimeout = null;

      const connectPromise = new Promise((resolve, reject) => {
        client
          .on('ready', () => {
            client.shell((err, shellStream) => {
              if (err) {
                client.end();
                return reject(err);
              }
              stream = shellStream;
              
              shellStream.on('data', (data) => {
                const str = data.toString('utf-8');
                buffer += str;
                
                const activePrompt = currentPrompt || promptRegex;
                if (activePrompt.test(buffer)) {
                  if (currentResolver) {
                    if (rejectTimeout) {
                      clearTimeout(rejectTimeout);
                      rejectTimeout = null;
                    }
                    const out = buffer;
                    buffer = '';
                    const resolveFn = currentResolver;
                    currentResolver = null;
                    currentPrompt = null;
                    resolveFn(out);
                  }
                }
              });

              shellStream.on('close', () => {
                log(`SSH shell stream closed for ${sessionKey}`);
                sessions.delete(sessionKey);
              });

              setTimeout(() => {
                buffer = ''; // clear login banner/prompt
                resolve();
              }, 1500);
            });
          })
          .on('error', (err) => {
            reject(err);
          })
          .connect({
            host,
            port: parseInt(port),
            username,
            password,
            readyTimeout: 10000,
          });
      });

      await connectPromise;

      const sshSessionObj = {
        type: 'ssh',
        connection: client,
        stream,
        shellPrompt: promptRegex,
        sendCommand: (cmd, customPrompt, timeoutMs = 10000) => {
          return new Promise((resolve, reject) => {
            if (!stream) {
              return reject(new Error('SSH Stream not available'));
            }
            currentResolver = resolve;
            currentPrompt = customPrompt || promptRegex;
            buffer = '';
            
            rejectTimeout = setTimeout(() => {
              currentResolver = null;
              currentPrompt = null;
              rejectTimeout = null;
              reject(new Error(`Command execution timeout: ${cmd}`));
            }, timeoutMs);

            stream.write(cmd + '\n');
          });
        },
        lastUsed: new Date()
      };

      sessions.set(sessionKey, sshSessionObj);
      log(`SSH connection successful to ${sessionKey}`);
      return res.json({ success: true, message: 'Connected successfully via SSH' });
    } else {
      return res.status(400).json({ success: false, error: `Unsupported protocol: ${protocol}` });
    }
  } catch (err) {
    log(`Connection failed to ${sessionKey}:`, err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Command execution endpoint
app.post('/api/olt-proxy/command', async (req, res) => {
  const { host, port, protocol, command, customPrompt } = req.body;
  if (!host || !port || !protocol || command === undefined) {
    return res.status(400).json({ success: false, error: 'Missing parameters' });
  }

  const sessionKey = `${host}:${parseInt(port, 10)}:${protocol}`;
  const session = sessions.get(sessionKey);

  if (!session) {
    return res.status(404).json({ success: false, error: 'Session not found. Please connect first.' });
  }
  try {
    assertSafeCommand(command);
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }

  session.lastUsed = new Date();

  try {
    const promptRegex = parsePrompt(customPrompt, session.shellPrompt);

    if (session.type === 'telnet') {
      // Without waitFor, send() returns after a fixed time, answer complete or not.
      const output = String(await session.connection.send(command, {
        waitFor: promptRegex,
        sendTimeout: 25000
      }));
      if (!promptRegex.test(output)) throw new Error(`Command execution timeout: ${command}`);
      return res.json({ success: true, output });
    } else if (session.type === 'ssh') {
      const output = await session.sendCommand(command, promptRegex, 15000);
      return res.json({ success: true, output });
    }
  } catch (err) {
    log(`Command execution failed on ${sessionKey}:`, err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Disconnect endpoint
app.post('/api/olt-proxy/disconnect', async (req, res) => {
  const { host, port, protocol } = req.body;
  if (!host || !port || !protocol) {
    return res.status(400).json({ success: false, error: 'Missing parameters' });
  }

  const sessionKey = `${host}:${parseInt(port, 10)}:${protocol}`;
  const session = sessions.get(sessionKey);

  if (session) {
    log(`Disconnecting session for ${sessionKey}`);
    try {
      if (session.type === 'telnet') {
        await session.connection.end();
      } else {
        session.connection.end();
      }
    } catch {}
    sessions.delete(sessionKey);
  }

  return res.json({ success: true, message: 'Disconnected successfully' });
});

// Clean up stale sessions periodically (every 10 minutes)
setInterval(() => {
  const now = new Date();
  const timeoutMs = 30 * 60 * 1000; // 30 minutes inactivity timeout
  for (const [key, value] of sessions.entries()) {
    if (now - value.lastUsed > timeoutMs) {
      log(`Cleaning up stale session: ${key}`);
      try {
        if (value.type === 'telnet') {
          value.connection.end();
        } else {
          value.connection.end();
        }
      } catch {}
      sessions.delete(key);
    }
  }
}, 10 * 60 * 1000);

app.listen(PORT, HOST, () => {
  log(`Bridge Agent Server listening on ${HOST}:${PORT}`);
  log(`Allowed OLT hosts: ${OLT_ALLOWED_HOSTS.join(', ')}`);
});
