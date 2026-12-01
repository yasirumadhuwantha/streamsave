// Keep remote media on yt-dlp's native HTTP downloader and the guarded proxy.
// FFmpeg receives local files only; manifests/external downloaders stay disabled.
function formatSelector(quality) {
  const size = quality === 'best' ? '' : `[aspect_ratio>=?1][height<=?${quality}]`;
  const portrait = quality === 'best' ? '' : `[aspect_ratio<1][width<=?${quality}]`;
  const choices = [];
  for (const protocol of ['https', 'http']) {
    for (const limit of [...new Set([size, portrait])]) {
      const filter = `[protocol=${protocol}]${limit}`;
      choices.push(`bestvideo${filter}+bestaudio[protocol=${protocol}]`, `best${filter}`);
    }
  }
  return choices.join('/');
}

function downloadError(output) {
  if (/ffmpeg.*(?:not found|not installed|could not be found)|ffprobe.*not found/i.test(output)) {
    return 'The download needs FFmpeg to merge audio and video. Install FFmpeg or set FFMPEG_PATH, then restart the app.';
  }
  if (/requested format.*not available|no video formats/i.test(output)) {
    return 'No compatible direct audio/video streams were found. Try Best Available and update yt-dlp. Manifest-only sources are not supported.';
  }
  if (/sign in.*bot|captcha|bot verification/i.test(output)) {
    return 'YouTube is requiring a bot verification check for this connection. Try again later; this app cannot bypass that check.';
  }
  if (/private video|sign in|login required|members.only|age.restricted|confirm your age|cookies/i.test(output)) {
    return 'The video requires login, age verification, or permission. This app only supports publicly accessible videos.';
  }
  if (/HTTP Error 403|HTTP Error 429|too many requests/i.test(output)) {
    return 'The video host refused or rate-limited the download. Update yt-dlp and try again later.';
  }
  if (/javascript runtime|challenge solving|n challenge|ejs/i.test(output)) {
    return 'YouTube JavaScript extraction failed. Update yt-dlp (including its EJS components); Node.js is enabled automatically.';
  }
  if (/unavailable|removed|not available in your country|geo.restricted/i.test(output)) {
    return 'The video is unavailable, removed, or region-restricted on this connection.';
  }
  if (/timed out|unable to download|name resolution|connection/i.test(output)) {
    return 'The video host could not be reached. Check your connection and try again.';
  }
  return 'The source could not be downloaded. Update yt-dlp or try another public video.';
}

module.exports = { formatSelector, downloadError };