const path = require('node:path');

function number(env, name, fallback, min = 1) {
  const value = env[name] === undefined ? fallback : Number(env[name]);
  if (!Number.isSafeInteger(value) || value < min) throw new Error(`Invalid ${name}`);
  return value;
}

function loadConfig(env = process.env) {
  const config = {
    port: number(env, 'PORT', 3000, 0),
    host: env.HOST || '0.0.0.0',
    origin: env.PUBLIC_ORIGIN ? new URL(env.PUBLIC_ORIGIN).origin : '',
    secureCookies: env.COOKIE_SECURE === 'true' || env.NODE_ENV === 'production',
    downloadDir: path.resolve(env.DOWNLOAD_DIR || path.join(__dirname, '../downloads')),
    ytdlp: env.YTDLP_PATH || 'yt-dlp',
    ffmpeg: env.FFMPEG_PATH || 'ffmpeg',
    concurrency: number(env, 'MAX_CONCURRENT_DOWNLOADS', 2),
    maxQueue: number(env, 'MAX_QUEUE', 10, 0),
    maxJobBytes: number(env, 'MAX_JOB_BYTES', 512 * 1024 * 1024),
    maxStorageBytes: number(env, 'MAX_STORAGE_BYTES', 5 * 1024 * 1024 * 1024),
    maxFileBytes: number(env, 'MAX_FILE_BYTES', 200 * 1024 * 1024),
    maxDuration: number(env, 'MAX_DURATION_SECONDS', 900),
    timeoutMs: number(env, 'JOB_TIMEOUT_SECONDS', 900) * 1000,
    ttlMs: number(env, 'FILE_TTL_SECONDS', 3600) * 1000,
    sessionMs: number(env, 'SESSION_TTL_SECONDS', 86400) * 1000,
    rateWindowMs: 60 * 60 * 1000,
    rateLimit: number(env, 'DOWNLOADS_PER_IP_HOUR', 10),
    maxSessions: number(env, 'MAX_SESSIONS', 5000),
  };
  if (config.maxStorageBytes < config.maxJobBytes) throw new Error('MAX_STORAGE_BYTES must cover MAX_JOB_BYTES');
  if (config.maxFileBytes > config.maxJobBytes) throw new Error('MAX_FILE_BYTES must not exceed MAX_JOB_BYTES');
  if (config.origin && !/^https?:\/\//.test(config.origin)) throw new Error('PUBLIC_ORIGIN must use HTTP or HTTPS');
  if (env.NODE_ENV === 'production' && (!config.origin.startsWith('https://') || !config.secureCookies)) {
    throw new Error('Production requires an HTTPS PUBLIC_ORIGIN and secure cookies');
  }
  return config;
}

module.exports = { loadConfig };