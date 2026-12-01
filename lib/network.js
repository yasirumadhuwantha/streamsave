const http = require('node:http');
const net = require('node:net');
const dns = require('node:dns').promises;

// IPv6 connections are deliberately unsupported: resolve public IPv4 and pin it.
const blocked = new net.BlockList();
[
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
].forEach(([address, prefix]) => blocked.addSubnet(address, prefix));

function isPublicAddress(address) {
  return net.isIP(address) === 4 && !blocked.check(address);
}

function validateUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) throw new Error('Provide a valid video URL (maximum 2048 characters).');
  let url;
  try { url = new URL(value); } catch { throw new Error('Provide a valid HTTP or HTTPS video URL.'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      (url.port && url.port !== (url.protocol === 'https:' ? '443' : '80'))) {
    throw new Error('Only HTTP/HTTPS URLs on standard ports without credentials are allowed.');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (hostname === 'localhost' || hostname.endsWith('.localhost') ||
      (net.isIP(hostname) && !isPublicAddress(hostname))) {
    throw new Error('Private and reserved network addresses are not allowed.');
  }
  url.hash = '';
  return url;
}

async function publicAddress(host, lookup = dns.lookup) {
  if (net.isIP(host)) {
    if (!isPublicAddress(host)) throw new Error('Blocked network destination');
    return host;
  }
  const addresses = await lookup(host, { all: true, family: 4 });
  if (!addresses.length || addresses.some(entry => !isPublicAddress(entry.address))) {
    throw new Error('Blocked network destination');
  }
  return addresses[0].address;
}

async function createProxy() {
  const sockets = new Set();
  const track = socket => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    socket.setTimeout(30000, () => socket.destroy());
    return socket;
  };
  const server = http.createServer(async (req, res) => {
    try {
      const url = validateUrl(req.url);
      if (url.protocol !== 'http:' || !['GET', 'HEAD', 'POST'].includes(req.method)) throw new Error('Blocked proxy request');
      const address = await publicAddress(url.hostname);
      if (req.destroyed) return;
      const headers = { ...req.headers, host: url.host };
      ['proxy-authorization', 'proxy-connection', 'connection', 'upgrade'].forEach(name => delete headers[name]);
      const upstream = http.request({
        hostname: address, port: 80, path: url.pathname + url.search,
        method: req.method, headers, agent: false,
      }, response => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      });
      upstream.on('socket', track);
      upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      res.on('close', () => upstream.destroy());
      req.pipe(upstream);
    } catch {
      res.writeHead(403);
      res.end('Destination blocked');
    }
  });
  server.on('connection', track);
  server.on('connect', async (req, client, head) => {
    try {
      const url = validateUrl(`https://${req.url}`);
      const address = await publicAddress(url.hostname);
      if (client.destroyed) return;
      const upstream = track(net.connect({ host: address, port: 443 }));
      upstream.on('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        client.pipe(upstream);
        upstream.pipe(client);
      });
      upstream.on('error', () => client.destroy());
      upstream.on('close', () => client.destroy());
      client.on('close', () => upstream.destroy());
    } catch { client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => { sockets.forEach(socket => socket.destroy()); server.close(); },
  };
}

module.exports = { validateUrl, publicAddress, isPublicAddress, createProxy };