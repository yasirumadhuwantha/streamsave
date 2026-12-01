const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createApp } = require('../server');
const { loadConfig } = require('../lib/config');
const { validateUrl, isPublicAddress, publicAddress, createProxy } = require('../lib/network');

async function setup(t, overrides = {}, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'downloader-test-'));
  const processes = [];
  const config = { ...loadConfig({ DOWNLOAD_DIR: dir }), rateLimit: 100, ...overrides };
  const service = createApp(config, {
    publicAddress: async () => '93.184.216.34',
    createProxy: async () => ({ url: 'http://127.0.0.1:1234', close() {} }),
    spawn(exe, args, spawnOptions) {
      const proc = new EventEmitter();
      proc.stdout = new PassThrough();
      proc.stderr = new PassThrough();
      proc.kill = () => { setImmediate(() => proc.emit('close', 1)); return true; };
      proc.complete = (code = 0, name = 'video.mp4', content = 'test-video') => {
        if (code === 0) fs.writeFileSync(path.join(spawnOptions.cwd, name), content);
        proc.emit('close', code);
      };
      processes.push({ proc, args, spawnOptions });
      return proc;
    },
    ...options,
  });
  const server = service.app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    service.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => setTimeout(resolve, 30));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  async function session() {
    const res = await fetch(`${base}/api/files`);
    assert.equal(res.status, 200);
    return res.headers.get('set-cookie').split(';')[0];
  }
  function post(cookie, body = { url: 'https://example.com/video', quality: '360' }, headers = {}) {
    return fetch(`${base}/api/download`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base,
        'X-Requested-With': 'Downloader', Cookie: cookie, ...headers }, body: JSON.stringify(body),
    });
  }
  return { ...service, base, session, post, processes, dir };
}

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('Timed out waiting for job');
}

test('validates configuration and requires an HTTPS production origin', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /HTTPS/);
  assert.throws(() => loadConfig({ MAX_QUEUE: '-1' }), /MAX_QUEUE/);
  assert.throws(() => loadConfig({ MAX_FILE_BYTES: '9999999999' }), /MAX_FILE_BYTES/);
  assert.equal(loadConfig({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://example.com' }).secureCookies, true);
});

test('rejects reserved IPs, credentials, alternate ports, and unsafe schemes', async () => {
  for (const url of ['http://127.0.0.1', 'http://2130706433', 'http://0x7f000001',
    'http://10.0.0.1', 'http://169.254.169.254', 'http://[::1]', 'http://[::ffff:127.0.0.1]',
    'file:///etc/passwd', 'ftp://example.com', 'https://user:pass@example.com', 'https://example.com:8443']) {
    assert.throws(() => validateUrl(url), undefined, url);
  }
  assert.equal(isPublicAddress('192.168.1.1'), false);
  assert.equal(isPublicAddress('93.184.216.34'), true);
  assert.equal(validateUrl('https://example.com/video#fragment').href, 'https://example.com/video');
  await assert.rejects(publicAddress('example.com', async () => [{ address: '10.0.0.1' }]), /Blocked/);
  await assert.rejects(publicAddress('example.com', async () => [{ address: '93.184.216.34' }, { address: '127.0.0.1' }]), /Blocked/);
  assert.equal(await publicAddress('example.com', async () => [{ address: '93.184.216.34' }]), '93.184.216.34');
});

test('guarded proxy blocks private HTTP and HTTPS CONNECT destinations', async t => {
  const proxy = await createProxy();
  t.after(() => proxy.close());
  const status = await new Promise((resolve, reject) => {
    http.get(proxy.url, { path: 'http://127.0.0.1:80/private' }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject);
  });
  assert.equal(status, 403);
  const reply = await new Promise((resolve, reject) => {
    const socket = net.connect(new URL(proxy.url).port, '127.0.0.1', () => socket.write('CONNECT 169.254.169.254:443 HTTP/1.1\r\nHost: 169.254.169.254\r\n\r\n'));
    socket.on('data', chunk => { resolve(chunk.toString()); socket.destroy(); });
    socket.on('error', reject);
  });
  assert.match(reply, /403 Forbidden/);
});

test('isolates visitor files, uses private IDs, and expires completed files', async t => {
  const s = await setup(t);
  const alice = await s.session();
  const bob = await s.session();
  const response = await s.post(alice);
  await waitFor(() => s.processes.length === 1);
  const { proc, args } = s.processes[0];
  assert.ok(args.includes('--ignore-config'));
  assert.ok(args.includes('--proxy'));
  assert.equal(args[args.indexOf('--js-runtimes') + 1], `node:${process.execPath}`);
  assert.ok(args.includes('--no-remote-components'));
  assert.ok(!args.includes('--ffmpeg-location'), 'default FFmpeg must be resolved from PATH by yt-dlp');
  assert.equal(args[args.indexOf('--postprocessor-args') + 1], 'FFmpeg_i:-protocol_whitelist file,pipe');
  assert.match(args[args.indexOf('-f') + 1], /bestvideo.*\+bestaudio/);
  assert.ok(!args.includes('--cookies-from-browser'));
  assert.equal(args[args.length - 2], '--');
  proc.stdout.write('[download] 50.0% of 1.0MiB at 1.0MiB/s ETA 00:01\n');
  proc.stderr.write('secret server filesystem path\n');
  proc.complete();
  const events = await response.text();
  assert.match(events, /"type":"done"/);
  assert.match(events, /50.0%/);
  assert.doesNotMatch(events, /secret server/);
  const files = await (await fetch(`${s.base}/api/files`, { headers: { Cookie: alice } })).json();
  assert.equal(files.length, 1);
  assert.ok(files[0].expires);
  assert.deepEqual(await (await fetch(`${s.base}/api/files`, { headers: { Cookie: bob } })).json(), []);
  const url = `${s.base}/api/files/${files[0].id}`;
  assert.equal((await fetch(url, { headers: { Cookie: bob } })).status, 404);
  const attachment = await fetch(url, { headers: { Cookie: alice } });
  assert.equal(await attachment.text(), 'test-video');
  assert.match(attachment.headers.get('content-disposition'), /attachment/);
  const job = s.jobs.get(alice.split('=')[1], files[0].id);
  job.expires = Date.now() - 1;
  assert.equal((await fetch(url, { headers: { Cookie: alice } })).status, 404);
  assert.deepEqual(s.jobs.files(alice.split('=')[1]), []);
  assert.equal(fs.existsSync(job.dir), false);
});

test('enforces sessions, same-origin requests, URL and quality validation', async t => {
  const s = await setup(t);
  const cookie = await s.session();
  assert.equal((await s.post('')).status, 401);
  assert.equal((await s.post(cookie, undefined, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await s.post(cookie, undefined, { 'X-Requested-With': '' })).status, 403);
  assert.equal((await s.post(cookie, { url: 'http://127.0.0.1' })).status, 400);
  assert.equal((await s.post(cookie, { url: 'https://example.com', quality: '--exec' })).status, 400);
  assert.equal((await s.post(cookie, { url: 'x'.repeat(5000) })).status, 413);
  assert.equal((await fetch(`${s.base}/downloads/anything`)).status, 404);
  const res = await fetch(`${s.base}/`);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.ok(res.headers.get('content-security-policy'));
});

test('limits concurrency and queue size and runs the next visitor fairly', async t => {
  const s = await setup(t, { concurrency: 1, maxQueue: 1 });
  const a = await s.session();
  const b = await s.session();
  const c = await s.session();
  const first = await s.post(a);
  assert.equal((await s.post(a)).status, 409);
  const second = await s.post(b);
  assert.equal(s.processes.length, 1);
  assert.equal((await s.post(c)).status, 503);
  s.processes[0].proc.complete();
  await first.text();
  await waitFor(() => s.processes.length === 2);
  s.processes[1].proc.complete();
  assert.match(await second.text(), /"type":"done"/);
});

test('enforces IP rate limits even across fresh sessions', async t => {
  const s = await setup(t, { rateLimit: 1 });
  await s.post(await s.session(), { url: 'http://127.0.0.1' });
  const response = await s.post(await s.session());
  assert.equal(response.status, 429);
  assert.ok(response.headers.get('retry-after'));
});

test('releases failed jobs and handles missing executables without leaking details', async t => {
  const s = await setup(t);
  const cookie = await s.session();
  const response = await s.post(cookie);
  await waitFor(() => s.processes.length === 1);
  const error = new Error('secret/path/not-found');
  error.code = 'ENOENT';
  s.processes[0].proc.emit('error', error);
  const events = await response.text();
  assert.match(events, /not installed/);
  assert.doesNotMatch(events, /secret\/path/);
  assert.equal(s.jobs.activeFor(cookie.split('=')[1]), false);
  assert.equal(fs.readdirSync(s.jobs.root).length, 0);
});

test('reports actionable format errors from split stderr without exposing diagnostics', async t => {
  const s = await setup(t);
  const response = await s.post(await s.session());
  await waitFor(() => s.processes.length === 1);
  const { proc } = s.processes[0];
  proc.stderr.write('secret/path ERROR: Requested for');
  proc.stderr.write('mat is not available');
  proc.complete(1);
  const events = await response.text();
  assert.match(events, /Best Available/);
  assert.doesNotMatch(events, /secret\/path/);
});

test('accepts merged MKV files and emits a safe merging status', async t => {
  const s = await setup(t);
  const cookie = await s.session();
  const response = await s.post(cookie);
  await waitFor(() => s.processes.length === 1);
  const { proc } = s.processes[0];
  proc.stdout.write('[Merger] Merging formats into "secret/path/video.mkv"\n');
  proc.complete(0, 'video.mkv');
  const events = await response.text();
  assert.match(events, /Merging downloaded audio and video/);
  assert.match(events, /"type":"done"/);
  assert.doesNotMatch(events, /secret\/path/);
});

test('passes custom FFmpeg executable locations to yt-dlp', async t => {
  const ffmpeg = path.join(os.tmpdir(), 'custom tools', 'ffmpeg.exe');
  const s = await setup(t, { ffmpeg });
  const response = await s.post(await s.session());
  await waitFor(() => s.processes.length === 1);
  const { proc, args } = s.processes[0];
  assert.equal(args[args.indexOf('--ffmpeg-location') + 1], ffmpeg);
  proc.complete();
  assert.match(await response.text(), /"type":"done"/);
});

test('explains missing FFmpeg when yt-dlp leaves separate tracks and exits zero', async t => {
  const s = await setup(t);
  const response = await s.post(await s.session());
  await waitFor(() => s.processes.length === 1);
  const { proc, spawnOptions } = s.processes[0];
  proc.stderr.write('WARNING: ffmpeg is not installed. The formats will not be merged');
  fs.writeFileSync(path.join(spawnOptions.cwd, 'video.f1.webm'), 'video');
  fs.writeFileSync(path.join(spawnOptions.cwd, 'video.f2.m4a'), 'audio');
  proc.emit('close', 0);
  assert.match(await response.text(), /FFMPEG_PATH/);
});

test('explains metadata-filter rejections even when yt-dlp exits successfully', async t => {
  const s = await setup(t);
  const response = await s.post(await s.session());
  await waitFor(() => s.processes.length === 1);
  const { proc } = s.processes[0];
  proc.stdout.write('[download] Video does not pass filter (!is_live & duration <=? 900), skipping ..\n');
  proc.emit('close', 0);
  assert.match(await response.text(), /duration or file-size limit/);
});

test('kills timed-out jobs and refuses work above reserved storage capacity', async t => {
  const s = await setup(t, { timeoutMs: 30, concurrency: 1, maxJobBytes: 1000, maxFileBytes: 500, maxStorageBytes: 1000 });
  const response = await s.post(await s.session());
  assert.equal((await s.post(await s.session())).status, 503);
  assert.match(await response.text(), /time limit/);
});

test('cancels active downloads when the browser disconnects', async t => {
  const s = await setup(t);
  const cookie = await s.session();
  const response = await s.post(cookie);
  await waitFor(() => s.processes.length === 1);
  await response.body.cancel();
  await waitFor(() => !s.jobs.activeFor(cookie.split('=')[1]));
  assert.equal(fs.readdirSync(s.jobs.root).length, 0);
});

test('cancels queued jobs without starting a downloader process', async t => {
  const s = await setup(t, { concurrency: 1, maxQueue: 1 });
  const first = await s.post(await s.session());
  const cookie = await s.session();
  const queued = await s.post(cookie);
  await queued.body.cancel();
  await waitFor(() => !s.jobs.activeFor(cookie.split('=')[1]));
  s.processes[0].proc.complete();
  await first.text();
  assert.equal(s.processes.length, 1);
});

test('rejects oversized resulting files and cleans their workspace', async t => {
  const s = await setup(t, { maxFileBytes: 4 });
  const response = await s.post(await s.session());
  await waitFor(() => s.processes.length === 1);
  s.processes[0].proc.complete();
  assert.match(await response.text(), /exceeds the allowed size/);
  assert.equal(fs.readdirSync(s.jobs.root).length, 0);
});

test('production sessions use Secure HttpOnly host-only cookies', async t => {
  const s = await setup(t, { secureCookies: true });
  const response = await fetch(`${s.base}/api/files`);
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /^__Host-downloader=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
  assert.doesNotMatch(cookie, /Domain=/i);
});