import { execSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { VIDEO_URL, DOWNLOAD_DIR, LOG_MODE, QUALITY } from './config';
import Logger from './lib/logger';

const log = new Logger({
  mode: LOG_MODE,
});

const YTDLP = 'C:/Users/User/AppData/Local/Microsoft/WinGet/Packages/yt-dlp.yt-dlp_Microsoft.Winget.Source_8wekyb3d8bbwe/yt-dlp.exe';

const task = function () {
  try {
    const url = VIDEO_URL.trim();
    if (!url) {
      log.warn('Please set VIDEO_URL in src/config.js');
      return;
    }

    // Make sure download dir exists
    if (!fs.existsSync(DOWNLOAD_DIR)) {
      fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
    }

    const outputTemplate = path.join(DOWNLOAD_DIR, '%(title)s.%(ext)s');

    log.debug(`Downloading: ${url}`);
    log.debug(`Saving to:   ${DOWNLOAD_DIR}`);

    const qualityFormat = QUALITY === 'best'
      ? 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best'
      : `bestvideo[height<=${QUALITY}][ext=mp4]+bestaudio[ext=m4a]/best[height<=${QUALITY}][ext=mp4]/best`;

    // Use yt-dlp with cookies from Firefox Developer Edition
    execSync(
      `"${YTDLP}" --cookies-from-browser "firefox:C:/Users/User/AppData/Roaming/Mozilla/Firefox/Profiles/g9w9ql3n.dev-edition-default" -f "${qualityFormat}" -o "${outputTemplate}" "${url}"`,
      { stdio: 'inherit' }
    );

    log.ok('Download complete!');
  } catch (err) {
    if (err.message && err.message.includes('yt-dlp')) {
      log.error('yt-dlp not found. Please install it:');
      console.log('\n  winget install yt-dlp.yt-dlp\n');
    } else {
      log.error(err.message || err);
    }
  }
};

task();
