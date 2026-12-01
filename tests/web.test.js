const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

test('brands the web app as Streamsave with a descriptive browser title', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const favicon = fs.readFileSync(path.join(__dirname, '../public/favicon.svg'), 'utf8');
  assert.match(html, /<title>Streamsave \| Local Video Downloader<\/title>/);
  assert.match(html, /<h1>Streamsave<\/h1>/);
  assert.doesNotMatch(html, /<h1>Video Downloader<\/h1>/);
  assert.match(favicon, /<title>Streamsave \| Local Video Downloader<\/title>/);
});

test('uses bundled Poppins fonts throughout the UI without external font requests', () => {
  const css = fs.readFileSync(path.join(__dirname, '../public/styles.css'), 'utf8');
  assert.doesNotMatch(css, /@import|fonts\.googleapis|JetBrains|Inter|monospace/);
  assert.match(css, /body\s*\{[^}]*font-family:\s*'Poppins', sans-serif;/);
  assert.match(css, /button, input, select\s*\{\s*font: inherit;/);
  const faces = [...css.matchAll(/@font-face\s*\{([^}]+)\}/g)];
  assert.equal(faces.length, 4);
  for (const [index, face] of faces.entries()) {
    assert.match(face[1], /font-family: 'Poppins'/);
    assert.ok(face[1].includes(`font-weight: ${400 + index * 100};`));
    const file = face[1].match(/url\('\/([^']+)'\)/)[1];
    const font = fs.readFileSync(path.join(__dirname, '../public', file));
    assert.equal(font.readUInt32BE(0), 0x00010000, 'Valid TrueType font header');
  }
  assert.match(fs.readFileSync(path.join(__dirname, '../public/fonts/OFL.txt'), 'utf8'), /SIL OPEN FONT LICENSE/);
});

test('quality dropdown has a CSP-safe arrow without blocking native interaction', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../public/styles.css'), 'utf8');
  assert.match(html, /<label for="quality">Quality<\/label>/);
  assert.match(html, /<div class="quality-select-wrap">\s*<select id="quality">/);
  assert.match(css, /\.quality-select-wrap\s*\{[^}]*position: relative/);
  const arrow = css.match(/\.quality-select-wrap::after\s*\{([^}]+)\}/)[1];
  assert.match(arrow, /border-right: 2px solid var\(--accent\)/);
  assert.match(arrow, /border-bottom: 2px solid var\(--accent\)/);
  assert.match(arrow, /pointer-events: none/);
  assert.doesNotMatch(css, /data:image/);
});

function setup(fetchImpl = async () => ({ ok: true, json: async () => [] })) {
  const elements = new Map();
  const element = () => ({
    textContent: '', innerHTML: '', value: '', hidden: false, disabled: false,
    style: {}, children: [], attributes: {}, classList: { remove() {} },
    addEventListener() {}, focus() {}, querySelectorAll() { return []; },
    setAttribute(key, value) { this.attributes[key] = value; },
    appendChild(child) { this.children.push(child); },
  });
  const context = vm.createContext({
    document: {
      getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
      createElement: element,
    },
    fetch: fetchImpl, TextDecoder, Date, console,
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8'), context);
  return { context, elements, run: code => vm.runInContext(code, context) };
}

test('parses yt-dlp progress and estimated sizes', () => {
  const { run } = setup();
  const progress = run("parseProgress('[download] 77.0% of ~ 26.88MiB at 738.3KiB/s ETA 00:10 (frag 107/138)')");
  assert.equal(progress.pct, 77);
  assert.equal(progress.size, '26.88MiB');
  assert.equal(progress.speed, '738.3KiB/s');
  assert.equal(progress.eta, '00:10');
  assert.equal(progress.frag, '107/138');
  assert.equal(run("parseProgress('Starting download').pct"), null);
});

test('updates stats and compares peak speeds across units', () => {
  const { run, elements } = setup();
  run("handleEvent('log', '[download] 77.0% of 26.88MiB at 1.2MiB/s ETA 00:10 (frag 107/138)')");
  run("handleEvent('log', '[download] 78.0% of 26.88MiB at 738.3KiB/s ETA 00:09')");
  assert.equal(elements.get('statSpeedPeak').textContent, 'Peak 1.2 MiB/s');
  assert.equal(elements.get('statEta').textContent, '00:09');
  assert.equal(elements.get('logPercent').textContent, '78.0%');
  assert.equal(elements.get('progressTrack').attributes['aria-valuenow'], 78);
});

test('escapes file names and handles invalid timestamps', () => {
  const { run } = setup();
  assert.equal(run(`escapeHtml('<script>"&')`), '&lt;script&gt;&quot;&amp;');
  assert.equal(run("timeAgo(undefined)"), 'Recently');
  assert.equal(run("guessQuality('ocean_720p.mp4')"), '720p');
});

test('renders files with MiB, quality, and working attachment links', async () => {
  const { run, elements } = setup(async () => ({ ok: true, json: async () => [
    { id: 'private-job-id', name: '<ocean>_720p.mp4', bytes: 1048576, mtime: new Date().toISOString() },
  ] }));
  await run('loadFiles()');
  assert.match(elements.get('fileList').innerHTML, /&lt;ocean&gt;_720p.mp4/);
  assert.match(elements.get('fileList').innerHTML, /1.0 MiB/);
  assert.match(elements.get('fileList').innerHTML, /\/api\/files\/private-job-id/);
  assert.equal(elements.get('savedCount').textContent, 1);
});

test('consumes split SSE chunks and restores controls on completion', async () => {
  const encoder = new TextEncoder();
  const payload = 'data: {"type":"log","data":"[download] 77.0% of 26.88MiB at 738.3KiB/s ETA 00:10"}\n\ndata: {"type":"done","data":"Download complete!"}\n\n';
  const chunks = [payload.slice(0, 32), payload.slice(32)];
  const { run, elements } = setup(async (url) => url === '/api/files'
    ? { ok: true, json: async () => [] }
    : { ok: true, body: { getReader: () => ({ read: async () => chunks.length ? { done: false, value: encoder.encode(chunks.shift()) } : { done: true } }) } });
  run("byId('urlInput').value = 'https://vimeo.com/123'; byId('quality').value = '360'");
  await run('startDownload({ preventDefault() {} })');
  assert.equal(elements.get('logPercent').textContent, '100.0%');
  assert.equal(elements.get('dlBtn').disabled, false);
  assert.equal(elements.get('spinner').hidden, true);
  assert.equal(elements.get('activeCount').textContent, '0');
});

test('shows server errors and restores controls', async () => {
  const { run, elements } = setup(async url => url === '/api/files'
    ? { ok: true, json: async () => [] }
    : { ok: false, json: async () => ({ error: 'No URL provided.' }) });
  run("byId('urlInput').value = 'https://vimeo.com/123'");
  await run('startDownload({ preventDefault() {} })');
  assert.match(elements.get('logOutput').children[0].textContent, /No URL provided/);
  assert.equal(elements.get('dlBtn').disabled, false);
});

test('submits downloads without a confirmation checkbox', async () => {
  let submitted = false;
  const { run, elements } = setup(async url => {
    if (url === '/api/download') submitted = true;
    return url === '/api/download'
      ? { ok: true, body: { getReader: () => ({ read: async () => ({ done: true }) }) } }
      : { ok: true, json: async () => [] };
  });
  run("byId('urlInput').value = 'https://example.com/video'");
  await run('startDownload({ preventDefault() {} })');
  assert.equal(submitted, true);
  assert.equal(elements.has('rightsConsent'), false);
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  assert.doesNotMatch(html, /rightsConsent|I own this content|Public, non-DRM videos only/);
});

test('reports a prematurely closed download stream', async () => {
  const { run, elements } = setup(async url => url === '/api/files'
    ? { ok: true, json: async () => [] }
    : { ok: true, body: { getReader: () => ({ read: async () => ({ done: true }) }) } });
  run("byId('urlInput').value = 'https://example.com/video'");
  await run('startDownload({ preventDefault() {} })');
  assert.match(elements.get('logOutput').children[0].textContent, /before the download completed/);
});