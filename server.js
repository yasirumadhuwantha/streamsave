const express = require('express');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const { loadConfig } = require('./lib/config');
const { validateUrl, publicAddress } = require('./lib/network');
const { createJobs } = require('./lib/jobs');

function createApp(config = loadConfig(), options = {}) {
  const app = express();
  const jobs = createJobs(config, options);
  const sessions = new Map();
  const rates = new Map();
  const cookieName = config.secureCookies ? '__Host-downloader' : 'downloader';
  // Never trust client-supplied forwarding headers. Enforce per-client limits
  // at the reverse proxy too; these IP limits are shared behind a proxy.
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    if (config.secureCookies) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  app.get('/healthz', (req, res) => res.json({ status: 'ok' }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.get('Sec-Fetch-Site') === 'cross-site') return res.status(403).json({ error: 'Cross-site requests are not allowed.' });
    if (req.method === 'POST') {
      const expected = config.origin || `${req.protocol}://${req.get('host')}`;
      if (req.get('origin') !== expected || !req.is('application/json') || req.get('X-Requested-With') !== 'Downloader') {
        return res.status(403).json({ error: 'Please submit downloads from this website.' });
      }
    }
    next();
  });
  app.use('/api', express.json({ limit: '4kb', strict: true }));
  app.use('/api', (req, res, next) => {
    const now = Date.now();
    const cookie = (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith(`${cookieName}=`));
    const token = cookie && cookie.slice(cookieName.length + 1);
    let session = /^[a-f0-9]{64}$/.test(token || '') && sessions.get(token);
    if (session && session.expires <= now && !jobs.activeFor(token)) { sessions.delete(token); session = null; }
    if (!session) {
      if (req.method !== 'GET' || req.path !== '/files') return res.status(401).json({ error: 'Session expired. Refresh the page and try again.' });
      if (sessions.size >= config.maxSessions) return res.status(503).json({ error: 'Server is busy. Try again later.' });
      const id = randomBytes(32).toString('hex');
      session = { id, expires: now + config.sessionMs };
      sessions.set(id, session);
      res.cookie(cookieName, id, { httpOnly: true, secure: config.secureCookies, sameSite: 'strict', path: '/', maxAge: config.sessionMs });
    }
    req.visitor = session.id;
    next();
  });
  app.post('/api/download', async (req, res) => {
    const ip = req.socket.remoteAddress;
    const now = Date.now();
    let rate = rates.get(ip);
    if (!rate || rate.until <= now) {
      if (!rates.has(ip) && rates.size >= config.maxSessions) return res.status(503).json({ error: 'Server is busy.' });
      rate = { count: 0, until: now + config.rateWindowMs };
      rates.set(ip, rate);
    }
    if (++rate.count > config.rateLimit) {
      res.set('Retry-After', String(Math.ceil((rate.until - now) / 1000)));
      return res.status(429).json({ error: 'Hourly download limit reached. Try again later.' });
    }
    let url;
    const quality = req.body.quality || '360';
    try {
      url = validateUrl(req.body.url);
      if (!['best', '1080', '720', '480', '360'].includes(quality)) throw new Error('Choose a supported quality.');
      if (jobs.activeFor(req.visitor)) return res.status(409).json({ error: 'You already have a queued or active download.' });
      if (jobs.full()) return res.status(503).json({ error: 'The download queue is full. Try again later.' });
      await (options.publicAddress || publicAddress)(url.hostname);
    } catch (error) {
      return res.status(400).json({ error: error.message.startsWith('getaddrinfo') ? 'Could not resolve the video host.' : error.message });
    }
    // Recheck admission after asynchronous DNS validation.
    if (res.destroyed) return;
    if (jobs.activeFor(req.visitor)) return res.status(409).json({ error: 'You already have a queued or active download.' });
    if (jobs.full() || !jobs.capacity()) return res.status(503).json({ error: 'Server capacity reached. Try again after files expire.' });
    res.set({ 'Content-Type': 'text/event-stream', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    jobs.enqueue(req.visitor, url.href, quality, res);
  });
  app.get('/api/files', (req, res) => res.json(jobs.files(req.visitor)));
  app.get('/api/files/:id', (req, res) => {
    const job = jobs.get(req.visitor, req.params.id);
    if (!job) return res.status(404).json({ error: 'File not found or expired.' });
    job.readers += 1;
    let released = false;
    const release = () => { if (!released) { released = true; job.readers -= 1; } };
    res.on('close', release);
    res.download(job.file.name, job.file.name, { root: job.dir, dotfiles: 'deny' }, error => {
      release();
      if (error && !res.headersSent) res.status(404).end();
    });
  });
  app.use(express.static(path.join(__dirname, 'public'), { dotfiles: 'deny' }));
  app.use((error, req, res, next) => {
    console.error('Request failed:', error.message);
    if (res.headersSent) return res.destroy();
    res.status(error.status === 413 ? 413 : 400).json({ error: 'Invalid request or server unavailable.' });
  });
  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [id, session] of sessions) if (session.expires <= now && !jobs.activeFor(id)) sessions.delete(id);
    for (const [ip, rate] of rates) if (rate.until <= now) rates.delete(ip);
  }, 60000);
  sweeper.unref();
  return { app, jobs, close() { clearInterval(sweeper); jobs.close(); } };
}

if (require.main === module) {
  const config = loadConfig();
  const service = createApp(config);
  const server = service.app.listen(config.port, config.host, () => console.log(`Downloader listening on ${config.host}:${config.port}`));
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  const stop = () => { service.close(); server.close(() => process.exit(0)); setTimeout(() => process.exit(1), 5000).unref(); };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

module.exports = { createApp };