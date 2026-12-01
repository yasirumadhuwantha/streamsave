const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const projectDir = __dirname;

function localConfig(env = process.env) {
  const { loadConfig } = require('./lib/config');
  // A local launcher must never inherit public binding or HTTPS cookie settings.
  return loadConfig({ ...env, HOST: '127.0.0.1', NODE_ENV: 'development',
    COOKIE_SECURE: 'false', PUBLIC_ORIGIN: '' });
}

function prepare(env) {
  if (Number(process.versions.node.split('.')[0]) < 22) {
    throw new Error('Install Node.js 22 or newer from https://nodejs.org/ and try again.');
  }
  const config = localConfig(env);
  const downloader = spawnSync(config.ytdlp, ['--version'], { env, timeout: 15000, windowsHide: true, encoding: 'utf8' });
  if (downloader.error || downloader.status !== 0) {
    throw new Error('yt-dlp could not run. Install it with: winget install --id yt-dlp.yt-dlp -e\nThen reopen the launcher. If installed manually, set YTDLP_PATH in .env to its full executable path.');
  }
  const ffmpeg = spawnSync(config.ffmpeg, ['-version'], { env, timeout: 15000, windowsHide: true, encoding: 'utf8' });
  if (ffmpeg.error || ffmpeg.status !== 0) {
    throw new Error('FFmpeg could not run. Install it with: winget install --id Gyan.FFmpeg -e\nThen reopen the launcher. If installed manually, set FFMPEG_PATH in .env to the full ffmpeg executable path.');
  }
  if (!fs.existsSync(path.join(projectDir, 'node_modules/express/package.json'))) {
    console.log('First-time setup: installing app dependencies. Internet access is required...');
    const install = process.platform === 'win32'
      ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm.cmd ci --omit=dev --ignore-scripts'], { cwd: projectDir, stdio: 'inherit', env })
      : spawnSync('npm', ['ci', '--omit=dev', '--ignore-scripts'], { cwd: projectDir, stdio: 'inherit', env });
    if (install.error || install.status !== 0) throw new Error('Dependency installation failed. Check your internet connection and Node.js/npm installation, then try again.');
  }
  return config;
}

function openBrowser(url) {
  const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(command, [url], { detached: true, stdio: 'ignore' });
  child.on('error', () => console.log(`Could not open your browser automatically. Open ${url} yourself.`));
  child.unref();
}

async function startLocal(config, browser = openBrowser, options = {}) {
  const { createApp } = require('./server');
  const service = createApp(config, options);
  const server = service.app.listen(config.port, '127.0.0.1');
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.once('listening', resolve);
    });
  } catch (error) {
    service.close();
    if (error.code === 'EADDRINUSE') throw new Error(`Port ${config.port} is already in use. Close the other downloader window, or set PORT to another number in .env.`);
    throw error;
  }
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  const url = `http://127.0.0.1:${server.address().port}`;
  config.origin = url;
  console.log(`\nLocal Video Downloader is ready: ${url}`);
  console.log('Keep this window open while using the app. Press Ctrl+C to stop.\n');
  try { browser(url); } catch { console.log(`Open ${url} in your browser.`); }
  return { server, service, url, close() { service.close(); server.close(); } };
}

async function main() {
  process.chdir(projectDir);
  const envPath = path.join(projectDir, '.env');
  const fileEnv = fs.existsSync(envPath) ? require('node:util').parseEnv(fs.readFileSync(envPath, 'utf8')) : {};
  const env = { ...fileEnv, ...process.env };
  const config = prepare(env);
  const local = await startLocal(config);
  const stop = () => {
    console.log('\nStopping downloader...');
    local.close();
    local.server.closeAllConnections();
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

if (require.main === module) main().catch(error => { console.error(`\n${error.message}`); process.exitCode = 1; });

module.exports = { localConfig, startLocal };