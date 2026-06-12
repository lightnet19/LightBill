const express = require('express');
const { Telnet } = require('telnet-client');
const { Client } = require('ssh2');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 9090;
const AGENT_TOKEN = process.env.AGENT_TOKEN || 'lnb_bridge_secret_token_2026';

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
  const token = authHeader.substring(7);
  if (token !== AGENT_TOKEN) {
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

  const sessionKey = `${host}:${port}:${protocol}`;
  log(`Connecting to ${sessionKey} using username: ${username}...`);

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
    } catch (e) {}
    sessions.delete(sessionKey);
  }

  try {
    const promptRegex = shellPrompt 
      ? new RegExp(shellPrompt.replace(/^\/|\/$/g, '')) 
      : /#|>$/;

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

  const sessionKey = `${host}:${port}:${protocol}`;
  const session = sessions.get(sessionKey);

  if (!session) {
    return res.status(404).json({ success: false, error: 'Session not found. Please connect first.' });
  }

  session.lastUsed = new Date();

  try {
    const promptRegex = customPrompt 
      ? new RegExp(customPrompt.replace(/^\/|\/$/g, '')) 
      : session.shellPrompt;

    if (session.type === 'telnet') {
      const output = await session.connection.send(command, {
        shellPrompt: promptRegex,
        timeout: 15000
      });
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

  const sessionKey = `${host}:${port}:${protocol}`;
  const session = sessions.get(sessionKey);

  if (session) {
    log(`Disconnecting session for ${sessionKey}`);
    try {
      if (session.type === 'telnet') {
        await session.connection.end();
      } else {
        session.connection.end();
      }
    } catch (e) {}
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
      } catch (e) {}
      sessions.delete(key);
    }
  }
}, 10 * 60 * 1000);

app.listen(PORT, () => {
  log(`Bridge Agent Server listening on port ${PORT}`);
  log(`Security check: Agent Token is configured.`);
});
