let peakSpeed = 0;
let isDownloading = false;
const byId = id => document.getElementById(id);

function parseProgress(line) {
  const pct = line.match(/(\d+\.?\d*)%/);
  const speed = line.match(/([\d.]+\s*[KMG]?i?B\/s)/);
  const eta = line.match(/ETA\s+([\d:]+)/);
  const size = line.match(/of\s+~?\s*([\d.]+\s*[KMG]?i?B)/);
  const frag = line.match(/frag\s+(\d+\/\d+)/);
  return {
    pct: pct ? Math.min(100, Math.max(0, parseFloat(pct[1]))) : null,
    speed: speed ? speed[1] : null,
    eta: eta ? eta[1] : null,
    size: size ? size[1] : null,
    frag: frag ? frag[1] : null,
  };
}

function timeAgo(dateStr) {
  const timestamp = new Date(dateStr).getTime();
  if (!Number.isFinite(timestamp)) return 'Recently';
  const diff = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function guessQuality(name) {
  const match = name.match(/(\d{3,4}p)/i);
  return match ? match[1].toLowerCase() : 'Video';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

async function loadFiles() {
  const list = byId('fileList');
  const refresh = byId('refreshBtn');
  refresh.disabled = true;
  refresh.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('/api/files');
    if (!response.ok) throw new Error('Could not load files');
    const files = await response.json();
    byId('fileCount').textContent = files.length;
    byId('savedCount').textContent = files.length;
    list.innerHTML = files.length ? files.map(file => `
      <div class="file-item">
        <div class="file-thumb"><svg class="icon" aria-hidden="true"><use href="#icon-file" /></svg></div>
        <div class="file-info">
          <div class="file-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</div>
          <div class="file-meta"><span class="quality-pill">${guessQuality(file.name)}</span><span>${Number.isFinite(file.bytes) ? (file.bytes / 1048576).toFixed(1) + ' MiB' : escapeHtml(file.size)}</span><span>· ${timeAgo(file.mtime || file.date)}</span></div>
        </div>
        <a class="dl-btn" href="/api/files/${escapeHtml(encodeURIComponent(file.id))}" download aria-label="Download ${escapeHtml(file.name)}" title="Download file"><svg class="icon" aria-hidden="true"><use href="#icon-download" /></svg></a>
      </div>`).join('') : '<div class="empty-state">No files yet. Your downloads will appear here.</div>';
  } catch {
    list.innerHTML = '<div class="empty-state">Could not load files. Try refreshing.</div>';
  } finally {
    refresh.disabled = false;
    refresh.setAttribute('aria-busy', 'false');
  }
}

function setProgress(pct) {
  byId('progressFill').style.width = pct + '%';
  byId('progressTrack').setAttribute('aria-valuenow', pct);
  byId('logPercent').textContent = pct.toFixed(1) + '%';
}

function addLine(cls, text) {
  const output = byId('logOutput');
  output.querySelectorAll('.log-line.active').forEach(line => line.classList.remove('active'));
  const line = document.createElement('div');
  line.className = `log-line ${cls}`;
  line.textContent = text;
  output.appendChild(line);
  // Keep long downloads from growing the DOM indefinitely.
  while (output.children.length > 500) output.firstElementChild.remove();
  output.scrollTop = output.scrollHeight;
}

function handleEvent(type, data) {
  if (type === 'log') {
    const progress = parseProgress(data);
    if (progress.pct !== null) setProgress(progress.pct);
    if (progress.size) byId('logSize').textContent = '· ' + progress.size;
    if (progress.speed) {
      byId('statSpeed').textContent = progress.speed;
      const unit = progress.speed.match(/[KMG]?i?B\/s/)[0];
      const power = { B: 0, K: 1, M: 2, G: 3 }[unit[0]];
      const bytes = parseFloat(progress.speed) * Math.pow(unit.includes('i') ? 1024 : 1000, power);
      if (bytes > peakSpeed) {
        peakSpeed = bytes;
        byId('statSpeedPeak').textContent = `Peak ${parseFloat(progress.speed).toFixed(1)} ${unit}`;
      }
    }
    if (progress.eta) byId('statEta').textContent = progress.eta;
    if (progress.frag) byId('statFrag').textContent = 'frag ' + progress.frag;
    addLine('active', data);
  } else if (type === 'done') {
    setProgress(100);
    byId('statEta').textContent = '00:00';
    addLine('done', data);
    loadFiles();
  } else if (['warn', 'info', 'error'].includes(type)) {
    addLine(type, data);
  }
}

async function startDownload(event) {
  event.preventDefault();
  const url = byId('urlInput').value.trim();
  if (!url || isDownloading) return;
  isDownloading = true;
  peakSpeed = 0;
  byId('dlBtn').disabled = true;
  byId('spinner').hidden = false;
  byId('downloadIcon').hidden = true;
  byId('dlBtnText').textContent = 'Downloading…';
  byId('activeCount').textContent = '1';
  byId('statSpeed').textContent = '—';
  byId('statSpeedPeak').textContent = 'Starting…';
  byId('statEta').textContent = '—';
  byId('statFrag').textContent = 'Connecting…';
  byId('logSize').textContent = '';
  byId('logOutput').innerHTML = '';
  setProgress(0);
  try {
    await sessionReady;
    const response = await fetch('/api/download', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'Downloader' },
      body: JSON.stringify({ url, quality: byId('quality').value }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Unable to start download');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let terminalEvent = false;
    const consume = block => {
      const payload = block.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
      if (!payload) return;
      const { type, data } = JSON.parse(payload);
      if (type === 'done' || type === 'error') terminalEvent = true;
      handleEvent(type, data);
    };
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, '\n');
      const parts = buffer.split('\n\n');
      buffer = parts.pop();
      parts.forEach(consume);
      if (done) { if (buffer.trim()) consume(buffer); break; }
    }
    if (!terminalEvent) throw new Error('Connection closed before the download completed. Please try again.');
  } catch (error) {
    addLine('error', 'Download error: ' + error.message);
  } finally {
    isDownloading = false;
    byId('dlBtn').disabled = false;
    byId('spinner').hidden = true;
    byId('downloadIcon').hidden = false;
    byId('dlBtnText').textContent = 'Download Again';
    byId('activeCount').textContent = '0';
  }
}

byId('urlInput').addEventListener('input', () => { byId('clearBtn').hidden = !byId('urlInput').value; });
byId('clearBtn').addEventListener('click', () => {
  byId('urlInput').value = '';
  byId('clearBtn').hidden = true;
  byId('urlInput').focus();
});
byId('downloadForm').addEventListener('submit', startDownload);
byId('refreshBtn').addEventListener('click', loadFiles);
const sessionReady = loadFiles();