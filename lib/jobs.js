const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { createProxy } = require('./network');
const { formatSelector, downloadError } = require('./downloader');

function directoryBytes(dir) {
  let bytes = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const name = path.join(dir, entry.name);
    if (entry.isDirectory()) bytes += directoryBytes(name);
    else if (entry.isFile()) bytes += fs.statSync(name).size;
  }
  return bytes;
}

function createJobs(config, options = {}) {
  const spawnProcess = options.spawn || spawn;
  const proxyFactory = options.createProxy || createProxy;
  // Only this managed subdirectory is cleaned; legacy downloads are untouched.
  const root = path.join(config.downloadDir, 'public-jobs');
  fs.mkdirSync(root, { recursive: true });
  const jobs = new Map();
  const queue = [];
  let running = 0;
  let stopping = false;

  function emit(job, type, data) {
    if (!job.res.destroyed && !job.res.writableEnded) {
      if (job.res.writableLength > 256 * 1024) job.res.destroy();
      else job.res.write(`data: ${JSON.stringify({ type, data })}\n\n`);
    }
  }

  function remove(job) {
    fs.rmSync(job.dir, { recursive: true, force: true });
    jobs.delete(job.id);
  }

  function cleanup() {
    const now = Date.now();
    for (const job of jobs.values()) {
      if (job.finished && job.expires <= now && !job.readers) remove(job);
    }
    // Old jobs from previous processes are never exposed to new sessions.
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[a-f0-9-]{36}$/.test(entry.name) || jobs.has(entry.name)) continue;
      const dir = path.join(root, entry.name);
      if (now - fs.statSync(dir).mtimeMs > config.ttlMs) fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  function capacity() {
    cleanup();
    const reserved = [...jobs.values()].filter(job => !job.finished).length * config.maxJobBytes;
    // Conservative: count active partial files as well as reservations.
    return directoryBytes(root) + reserved + config.maxJobBytes <= config.maxStorageBytes;
  }

  async function run(job) {
    running += 1;
    job.started = true;
    let proxy;
    let timer;
    let monitor;
    let failure;
    let diagnostics = '';
    let skipped = false;
    const fail = message => {
      failure = failure || message;
      if (job.proc) job.proc.kill('SIGKILL');
    };
    job.cancel = () => fail('Download cancelled because the connection closed.');
    try {
      emit(job, 'info', 'Starting download. Keep this page open until it finishes.');
      proxy = await proxyFactory();
      if (failure || stopping || job.res.destroyed) throw new Error('Download cancelled.');
      const format = formatSelector(job.quality);
      const args = [
        '--ignore-config', '--no-cache-dir', '--no-playlist', '--playlist-end', '1',
        '--no-exec', '--no-write-info-json', '--no-write-thumbnail', '--no-write-subs',
        '--no-js-runtimes', '--js-runtimes', `node:${process.execPath}`, '--no-remote-components',
        ...(config.ffmpeg && config.ffmpeg !== 'ffmpeg' ? ['--ffmpeg-location', config.ffmpeg] : []),
        '--merge-output-format', 'mkv',
        '--postprocessor-args', 'FFmpeg_i:-protocol_whitelist file,pipe',
        '--proxy', proxy.url, '--geo-verification-proxy', proxy.url,
        '--socket-timeout', '20', '--retries', '2', '--fragment-retries', '2',
        '--downloader', 'http:native', '--downloader', 'https:native',
        '--match-filter', `!is_live & duration <=? ${config.maxDuration}`,
        '--max-filesize', String(config.maxFileBytes),
        '--restrict-filenames', '--windows-filenames',
        '-f', format, '-o', path.join(job.dir, '%(title).80s.%(ext)s'),
        '--newline', '--no-colors', '--', job.url,
      ];
      const env = { ...process.env, HTTP_PROXY: proxy.url, HTTPS_PROXY: proxy.url,
        ALL_PROXY: proxy.url, NO_PROXY: '', http_proxy: proxy.url,
        https_proxy: proxy.url, all_proxy: proxy.url, no_proxy: '' };
      job.proc = spawnProcess(config.ytdlp, args, { cwd: job.dir, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      timer = setTimeout(() => fail('Download exceeded the time limit.'), config.timeoutMs);
      monitor = setInterval(() => {
        try {
          if (directoryBytes(job.dir) > config.maxJobBytes) fail('Download exceeded the disk limit.');
        } catch { fail('Download storage is unavailable.'); }
      }, 500);
      for (const stream of [job.proc.stdout, job.proc.stderr]) {
        let buffer = '';
        stream.on('data', chunk => {
          buffer += chunk.toString();
          diagnostics = (diagnostics + chunk.toString()).slice(-32768);
          const lines = buffer.split(/[\r\n]+/);
          buffer = lines.pop().slice(-8192);
          for (const line of lines) {
            if (/^\[download\].*\d.*%/.test(line)) emit(job, 'log', line.slice(0, 500));
            if (/^\[Merger\]/.test(line)) emit(job, 'info', 'Merging downloaded audio and video. Please wait.');
            if (/does not pass filter|larger than.*max-filesize|aborting/i.test(line)) skipped = true;
          }
        });
      }
      const code = await new Promise((resolve, reject) => {
        job.proc.once('error', reject);
        job.proc.once('close', resolve);
      });
      if (failure) throw new Error(failure);
      if (code !== 0) throw new Error(downloadError(diagnostics));
      if (skipped || /does not pass filter|larger than.*max-filesize/i.test(diagnostics)) {
        throw new Error('The video exceeds the duration or file-size limit, or is a live stream.');
      }
      const files = fs.readdirSync(job.dir).filter(name => /\.(mp4|webm|mkv|mov|m4a|mp3|ogg|opus)$/i.test(name));
      if (files.length !== 1 || directoryBytes(job.dir) > config.maxJobBytes) {
        if (/ffmpeg.*(?:not found|not installed|could not be found)/i.test(diagnostics)) throw new Error(downloadError(diagnostics));
        throw new Error('No supported file was produced. Check that FFmpeg is installed and try a shorter public video.');
      }
      const name = files[0];
      const stat = fs.lstatSync(path.join(job.dir, name));
      if (!stat.isFile() || stat.size === 0 || stat.size > config.maxFileBytes) throw new Error('The resulting file exceeds the allowed size or is empty.');
      job.file = { id: job.id, name, bytes: stat.size, mtime: new Date().toISOString() };
      emit(job, 'done', 'Download complete! Save the file before it expires.');
    } catch (error) {
      const safe = failure || (error.code === 'ENOENT' ? 'The downloader is not installed on the server.' :
        (error.message.startsWith('The ') || error.message.startsWith('No supported') || error.message === downloadError(diagnostics) ? error.message : 'Download failed. Please try another public video.'));
      emit(job, 'error', safe);
    } finally {
      clearTimeout(timer);
      clearInterval(monitor);
      if (proxy) proxy.close();
      job.finished = true;
      job.expires = Date.now() + config.ttlMs;
      job.cancel = null;
      if (!job.res.writableEnded) job.res.end();
      if (!job.file) remove(job);
      running -= 1;
      pump();
    }
  }

  function pump() {
    while (!stopping && running < config.concurrency && queue.length) run(queue.shift());
  }

  const sweeper = setInterval(() => { try { cleanup(); } catch (error) { console.error('Cleanup failed:', error.message); } }, 30000);
  sweeper.unref();

  return {
    root,
    activeFor: owner => [...jobs.values()].some(job => job.owner === owner && !job.finished),
    full: () => running >= config.concurrency && queue.length >= config.maxQueue,
    capacity,
    enqueue(owner, url, quality, res) {
      const id = randomUUID();
      const job = { id, owner, url, quality, res, dir: path.join(root, id), readers: 0 };
      fs.mkdirSync(job.dir);
      jobs.set(id, job);
      const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': heartbeat\n\n'); }, 15000);
      res.on('close', () => {
        clearInterval(heartbeat);
        if (job.finished) return;
        if (job.cancel) job.cancel();
        else if (!job.started) {
          const index = queue.indexOf(job);
          if (index !== -1) queue.splice(index, 1);
          remove(job);
        }
      });
      queue.push(job);
      emit(job, 'info', `Queued. Files expire ${Math.round(config.ttlMs / 60000)} minutes after completion.`);
      pump();
    },
    files(owner) {
      cleanup();
      return [...jobs.values()].filter(job => job.owner === owner && job.finished && job.file)
        .map(job => ({ ...job.file, expires: new Date(job.expires).toISOString() }));
    },
    get(owner, id) {
      const job = jobs.get(id);
      return job && job.owner === owner && job.finished && job.file && job.expires > Date.now() ? job : null;
    },
    close() {
      stopping = true;
      clearInterval(sweeper);
      for (const job of jobs.values()) {
        if (job.cancel) job.cancel();
        else if (!job.finished) { job.finished = true; job.res.end(); remove(job); }
      }
      queue.length = 0;
    },
  };
}

module.exports = { createJobs, directoryBytes };